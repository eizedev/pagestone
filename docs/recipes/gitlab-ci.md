---
title: Print reports in GitLab CI
description: A GitLab pipeline prints one PDF per customer each month and keeps them as artifacts - what the runner needs once for the print browser, the pipeline to copy, the schedule and the common errors.
---

# Print reports in GitLab CI

A scheduled pipeline prints the [monthly service reports](service-reports.md) and keeps the PDFs for
download. No server runs in between.

## Set up the runner once { #runner }

You need a runner of your own with the
[Docker executor](https://docs.gitlab.com/runner/executors/docker/), version 19.0 or later. Pagestone's
print browser needs a setting that the shared runners of GitLab.com do not let you change.

1. On the runner's machine, put the settings file beside the runner's configuration:

    ```bash
    sudo curl -fsSL -o /etc/gitlab-runner/seccomp.json https://raw.githubusercontent.com/eizedev/pagestone/v0.2.1/docker/seccomp.json
    ```

    If the runner itself runs in a container, put the file into the folder that is mounted there as
    `/etc/gitlab-runner`.

2. Name the file in `/etc/gitlab-runner/config.toml`, in the part `[runners.docker]` of the runner:

    ```toml
    security_opt = ["no-new-privileges", "seccomp=/etc/gitlab-runner/seccomp.json"]
    ```

    The runner reads the change by itself.

The runner pulls Pagestone's image before each job, so its
[security fixes](../getting-started/container.md#published-images) arrive by themselves. That is the
runner's default. Check it if your `config.toml` sets a `pull_policy`.

The setting for `security_opt` holds for every job of this runner. The profile allows
[three more system calls](../getting-started/host.md#the-seccomp-profile) than Docker's default. If other
people use the runner too, set one up for this project alone.

## The pipeline { #pipeline }

1. Put the [files of the example](service-reports.md#print) into a private GitLab project. You do not
   need `print.sh` there.
2. Save this as [`.gitlab-ci.yml`](../assets/recipes/service-reports/gitlab-ci.yml){ download=".gitlab-ci.yml" }:

    ```yaml
    --8<-- "recipes/service-reports/gitlab-ci.yml"
    ```

3. Try it: start a pipeline by hand with the variable `MONTH` set to `2026-11`. The three PDFs are the
   artifacts of the job `reports`. GitLab deletes them after 30 days, so save what you need longer.
   Members of the project from the Developer role up can download them. `expire_in` and `access` in the
   file change both.
4. In the project's CI/CD settings, set the variable `AVAILABILITY_URL` to the address where your
   monitoring offers `availability.csv`.
5. Add a [schedule](https://docs.gitlab.com/ci/pipelines/schedules/) for the second of each month.
   Without `MONTH`, the pipeline prints last month.

When the data has no rows for the month, or [something else is wrong](service-reports.md#wrong), the
pipeline fails. GitLab then sends its usual mail about a failed pipeline.

## When it fails { #errors }

| What you see | What to do |
| --- | --- |
| `browser-sandbox` | The browser cannot set up its sandbox. Check `security_opt` and the path of the settings file. |
| The job hangs, or its log shows the start of a server | Set `entrypoint: [""]`, as in the sample. The image starts the server by default. |
| `Permission denied` on a file | The image's user has the number 10001. GitLab lets it write into the project's folder, unless `FF_DISABLE_UMASK_FOR_DOCKER_EXECUTOR` is on. |
| GitLab refuses the variable `MONTH` | Allow [pipeline variables](https://docs.gitlab.com/ci/variables/#restrict-pipeline-variables) for your role in the project's CI/CD settings. |

## What was tested { #tested }

This pipeline ran in GitLab 19.7 with GitLab Runner 19.7, set up as above. It runs again when
the example, this page, the image's Dockerfile or its seccomp profile changes, but not for every change
to Pagestone itself. The schedule and other versions are not tested.
