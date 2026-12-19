---
title: Chart example
description: A complete render request that draws a line, a bar, a pie, a gauge and a heatmap chart, each from its own data set, as written.
---

# Chart example

This request draws a line, a bar, a pie, a gauge and a heatmap chart, each from its own data set. It
renders as it stands, for example with `pagestone render charts.json -o charts.pdf`. The
[charts](charts.md) page explains each field.

```json
{
  "schemaVersion": 1,
  "data": [
    {
      "name": "uptime",
      "format": "csv",
      "types": [{ "column": "availability", "type": "number" }],
      "content": "month,availability\nJul,99.95\nAug,99.71\nSep,99.98\nOct,99.9\n"
    },
    {
      "name": "tickets",
      "format": "csv",
      "types": [
        { "column": "opened", "type": "number" },
        { "column": "closed", "type": "number" }
      ],
      "content": "quarter,opened,closed\nQ1,120,110\nQ2,98,102\nQ3,143,131\n"
    },
    {
      "name": "channels",
      "format": "csv",
      "types": [{ "column": "tickets", "type": "number" }],
      "content": "channel,tickets\nEmail,120\nPhone,45\nChat,80\n"
    },
    {
      "name": "current",
      "format": "csv",
      "types": [{ "column": "availability", "type": "number" }],
      "content": "availability\n99.95\n"
    },
    {
      "name": "incidents",
      "format": "csv",
      "types": [{ "column": "count", "type": "number" }],
      "content": "day,team,count\nMon,Web,3\nTue,Web,1\nMon,Mail,2\nTue,Mail,4\n"
    }
  ],
  "report": {
    "schemaVersion": 1,
    "sections": [
      {
        "blocks": [
          {
            "type": "chart",
            "chart": "line",
            "data": "uptime",
            "category": "month",
            "series": [{ "column": "availability", "label": "Availability" }],
            "number": { "style": "percent", "digits": 2 }
          },
          {
            "type": "chart",
            "chart": "bar",
            "data": "tickets",
            "title": "Tickets per quarter",
            "category": "quarter",
            "series": [
              { "column": "opened", "label": "Opened" },
              { "column": "closed", "label": "Closed" }
            ],
            "labels": true
          },
          {
            "type": "chart",
            "chart": "pie",
            "data": "channels",
            "category": "channel",
            "value": "tickets",
            "donut": true
          },
          {
            "type": "chart",
            "chart": "gauge",
            "data": "current",
            "value": "availability",
            "min": 99,
            "max": 100,
            "label": "Availability",
            "number": { "style": "percent", "digits": 2 }
          },
          {
            "type": "chart",
            "chart": "heatmap",
            "data": "incidents",
            "x": "day",
            "y": "team",
            "value": "count",
            "labels": true
          }
        ]
      }
    ]
  }
}
```
