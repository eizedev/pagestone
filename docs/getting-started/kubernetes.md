---
title: Kubernetes
description: An example manifest that runs the Pagestone REST server on Kubernetes under the restricted Pod Security Standard - seccomp profile for Chromium's sandbox, probes, memory and slots, the jobs' folder, Service, Ingress and NetworkPolicies - and which parts of it are untested.
---

# Kubernetes

[`docker/kubernetes.example.yaml`](https://github.com/eizedev/pagestone/blob/main/docker/kubernetes.example.yaml)
runs the REST server of the [container image](container.md) on Kubernetes: one replica in the
namespace `pagestone`, behind an Ingress, with NetworkPolicies that let it reach nothing. This page
explains each part. Read the container page first: the image, its user and its writable places are
the same here.

**The manifest is untested.** CI builds and checks the image with Docker and Compose, but applies
nothing to a cluster, and no part of this page has run on one. In particular, these are not
checked:

- that a `Localhost` seccomp profile lets Chromium set up its sandbox under your container runtime
  and its AppArmor profile;
- the probes' timing on a slow node;
- the size limits of the two `emptyDir` volumes, and the slots the server works out from the pod's
  memory limit;
- what happens when the pod runs out of memory: under cgroup v2, the kill may end the whole
  container and every render in it ([capacity](../reference/operations.md#capacity));
- the NetworkPolicies, which need a network plugin that enforces them, and which assume the plugin
  lets the kubelet's probes from the node through.

Check each on your cluster before the first report ([check it](#check)).

## Set it up { #setup }

1. Put the seccomp profile on every node the pod may run on ([seccomp](#seccomp)).
2. Check the image's signature: run the commands of the
   [container image](container.md#container-image) section from `digest=` to `cosign verify`, in
   the shell you go on in. The tag in the first of them is the release's minor line. Go on only if
   `cosign` reports the signature as verified. `PAGESTONE_IMAGE` then names the image by the digest
   that was checked. The pod runs that digest, not a tag, so a node that pulls again gets the same
   image.
3. Make a token and note its `sha256`. The token itself goes to your callers:

    ```bash
    docker run --rm --entrypoint pagestone "$PAGESTONE_IMAGE" \
      token new --name reports --scope render
    ```

4. In a copy of the manifest, replace what its header lists. The whole `image:` value becomes what
   `echo "$PAGESTONE_IMAGE"` prints, and the comment above it the tag you checked. Then the host
   name `reports.example.com`, the token's `sha256` and the namespace of your ingress controller.
5. Apply it:

    ```bash
    kubectl apply -f kubernetes.yaml
    ```

The configuration file is the Secret `pagestone-config`, mounted as `/etc/pagestone/config.json`.
It holds the [tokens](../reference/tokens.md#the-entries); every other
[setting](../reference/configuration.md) may go there too, or into a variable of the Deployment.
The server reads the file when it starts, so a changed token takes effect with
`kubectl -n pagestone rollout restart deployment/pagestone`.

```yaml
--8<-- "docker/kubernetes.example.yaml:config"
```

## Check it { #check }

```bash
kubectl -n pagestone rollout status deployment/pagestone
kubectl -n pagestone exec deploy/pagestone -- pagestone install-browser --check
kubectl -n pagestone port-forward deploy/pagestone 8080:8080 &
sleep 2
curl --fail-with-body --json @invoice.json \
  --header "Authorization: Bearer <token>" http://127.0.0.1:8080/v1/render --output invoice.pdf
kill %1
```

The pod becomes ready once the browser started and passed its check. `install-browser --check`
starts the browser the way every print does, and exits with 4 and the code `browser-sandbox` when the node
does not let Chromium set up its sandbox ([printing](../concepts/printing.md#the-sandbox)). The
last three commands send a request through a port of your machine; `localhost` passes the
[Host check](../reference/rest-api.md#host-and-origin). `invoice.json` is any request, such as
[the repository's example](https://github.com/eizedev/pagestone/blob/main/examples/invoice.json).

## The Deployment { #deployment }

```yaml
--8<-- "docker/kubernetes.example.yaml:deployment"
```

- **User and file system.** The pod runs as the user 10001 of the image, with a read-only root,
  no capabilities and no privilege escalation, as the restricted Pod Security Standard of the
  namespace demands. It needs no service account token, and no variables for the namespace's
  Services, which can stop the start
  ([starting the server](../reference/rest-api.md#starting-the-server)).
- **Probes.** The startup and readiness probes ask `/readyz`: ready once the browser started, and
  not ready while the browser has work that ran past its time limit, or the server stops. The
  startup probe allows 60 s, twice `limits.browserStartMs`; raise its `failureThreshold` with that
  setting. The liveness probe asks `/healthz`, which answers while the process does. So a pod whose
  browser is stuck leaves the Service but is not restarted; with sign-in by OpenID Connect, a pod
  whose issuers' keys are not read yet is not restarted either. The probes are not subject to the
  Host check.
- **Memory and slots.** With the memory limit of 2 GiB, two slots fit at the defaults
  ([capacity](../reference/operations.md#capacity)). The server takes no more than the CPUs it sees,
  which without a CPU limit are the node's. Keep the request equal to the limit, so the pod is not
  the first to go when the node runs short.
- **Stop.** `terminationGracePeriodSeconds` lets the requests that wait for their answer, such as
  `/v1/render`, finish: the time limit of 60 s, and the server's 5 s. Running jobs are cancelled
  at once.

### Seccomp { #seccomp }

Chromium's sandbox creates namespaces, which the runtime's default profile (`RuntimeDefault`)
forbids, as Docker's does ([the seccomp profile](host.md#the-seccomp-profile)). So the pod
names the image's profile as a `Localhost` profile, which the restricted standard allows. The
kubelet reads it from its own folder on each node, `/var/lib/kubelet/seccomp/` by default: copy
[`docker/seccomp.json`](https://github.com/eizedev/pagestone/blob/main/docker/seccomp.json) there
as `pagestone/seccomp.json`. A pod on a node without the file does not start. Pagestone never
prints without the sandbox, so `Unconfined` is not an option.

## Writable places { #writable }

The root is read-only, so the pod writes to two `emptyDir` volumes:

| Volume | Mounted at | What it holds |
| --- | --- | --- |
| `tmp` | `/tmp`, in memory, 512 MiB | Chromium's profile, its shared memory and the temporary files of a render. It counts against the memory limit. |
| `jobs` | `/var/lib/pagestone/jobs`, on the node's disk, 2 GiB | The PDFs of [jobs](../reference/rest-api.md#jobs) and the requests that wait: up to `jobs.maxStoredBytes` and `jobs.maxQueued` requests of `limits.requestBytes`, each with the description of the report it names (at most 16 MiB). A pod past a size limit is evicted. |

`PAGESTONE_JOBS_DIR` names the subfolder `files`, not the volume itself. The server refuses a
`jobs.dir` that others may enter, and an `emptyDir` lets everyone in, as does a volume with
`fsGroup`. A folder it creates itself gets mode 0700, so no init container has to change the
volume, which the restricted standard would not let run as root.

Where the jobs' volume comes from is your choice. A PersistentVolumeClaim works the same way:
mount it at `/var/lib/pagestone/jobs`, and keep `jobs.dir` a subfolder the server creates. A
claim that only one node may mount (`ReadWriteOnce`) needs `strategy: Recreate` in the Deployment,
or the new pod of an update waits for the old one's volume. Jobs
do not survive a restart either way: the server removes the job files it finds when it starts.

The root is read-only, so [`storage.dir`](../reference/configuration.md#the-storage-folder) needs a volume
of its own too: a PersistentVolumeClaim, since an `emptyDir` goes with the pod. Name a subfolder of its mount, as for
the jobs. The [uploaded reports](../concepts/uploads-setup.md#the-folder) are in it, so back it up.

## Your own templates, reports and fonts { #folders }

Mount the folders of [`templates.dir`](../concepts/templates.md#your-own-templates),
[`reports.dir`](../concepts/reports.md) and [`fonts.dir`](../concepts/fonts.md#your-own-fonts) read-only, from
a ConfigMap or a volume. A ConfigMap holds at most 1 MiB, which two font files often pass. For reports in a
ConfigMap named `reports`, add to the container and the pod of the Deployment:

```yaml
          env:
            - name: PAGESTONE_REPORTS_DIR
              value: /descriptions
          volumeMounts:
            - name: descriptions
              mountPath: /descriptions
              readOnly: true
      volumes:
        - name: descriptions
          configMap:
            name: reports
```

To bring in a change, apply the ConfigMap again. Kubernetes updates the files in the pod after a
while, and the server then [takes them over](../concepts/folders.md) without a new rollout. The log has the
event `folders_changed`.

- Mount the whole volume, without `subPath`: Kubernetes never updates a file mounted with it.
- A ConfigMap holds at most 1 MiB, and its keys have no `/`. For an [area](../concepts/reports.md#the-folder)
  give the key a path under `items`, such as `path: monitoring/sla-report.json`. A template is a folder,
  so its files need such paths too. A
  [template](company-design.md) of a design and a small logo fits a ConfigMap. For more or larger files, use a volume.

## Service, Ingress and the Host check { #service }

```yaml
--8<-- "docker/kubernetes.example.yaml:service"
```

```yaml
--8<-- "docker/kubernetes.example.yaml:ingress"
```

The Ingress ends TLS and passes requests for `reports.example.com` to the Service. The
Deployment sets `server.publicUrl` to that address: the server names it in the links it returns,
and its host passes the [Host check](../reference/rest-api.md#host-and-origin). Clients inside the
cluster call the Service as `http://pagestone.pagestone.svc:8080`, a name `server.allowedHosts`
lists with its short and full forms. Add the name of any other route to the server there.

A request may be up to `limits.requestBytes` (64 MiB) and take up to 60 s in all, the wait for a
slot included (`limits.jobTimeoutMs`). Raise your ingress controller's limits on the body size and
the read timeout above those, or it refuses or cuts off larger and slower reports.

## NetworkPolicy { #networkpolicy }

```yaml
--8<-- "docker/kubernetes.example.yaml:networkpolicy"
```

The first policy shuts every pod of the namespace off; the second lets requests from the ingress
controller's namespace reach port 8080, and nothing out. Pagestone needs no network to print
([network requests](../network-requests.md)). Clients inside the cluster need a rule of their own
under `ingress`, with a `namespaceSelector` or `podSelector` that matches them.

### Egress { #egress }

Two features reach out, and each needs a rule under `egress`, with the cluster's DNS on port 53
when it names hosts:

- [Webhooks](../reference/webhooks.md): HTTPS to the hosts of `webhooks.allowedHosts`.
- Sign-in with [OpenID Connect](../reference/tokens.md#openid-connect): HTTPS to each issuer, for
  its keys.

## More than one replica { #replicas }

A job lives in the server that took it: its status and its PDF are in that pod's memory and
volume, so another pod answers 404 for it. `/v1/render` and `/v1/validate` keep nothing between
requests and work on any pod. More replicas therefore need every request of a job sent to the
pod that created it, such as by session affinity on the Service or the Ingress, or callers that
use `/v1/render` only.

With [uploaded reports](../concepts/uploaded-reports.md), run one pod. Several would need a network volume for their
`storage.dir`, and none was [tested](../concepts/uploads-setup.md#tested).

## Update { #update }

Check the new image as in [setup](#setup), put the new `image:` value and its tag into the
manifest, and apply again. The new pod starts its browser and becomes ready; the old one finishes
the requests that wait for their answer within the grace period. Its jobs are cancelled and gone
with it, so their callers get 404.
