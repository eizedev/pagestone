// The codes of blocks, charts, text and diagrams (entry.ts). The limits behind the codes that end
// in -too-large or -too-many are on docs/concepts/limits.md and the page of each block.
import { ENGINE_ANSWERS, entry, inArea, overLimit } from "./entry.ts";

export const BLOCK_CODES = inArea(
  "blocks",
  "reference/blocks.md#errors",
  {
    "block-data-missing": entry(
      "critical",
      "A block names a data set the request does not have; validation of a request finds it first.",
      "Add the data set to the request, or correct the block's `data`.",
    ),
    "block-column-missing": entry(
      "critical",
      "A block names a column its data set does not have, or a total names a column the table does not show. Names match exactly, case included; the message says when only the case differs.",
      "Correct the name, which `path` points at in the request, or give the data a column of that name. Where the operator sets `render.namesInProblems`, the message names the column too.",
      { see: "reference/problems.md#names-in-problems" },
    ),
    "block-value": entry(
      "critical",
      "A value cannot be shown as the block asks, such as text in a column to add up, a date that does not exist or a tax rate above 100. In a line items block, also a taxed line without the words for its tax.",
      "Fix the value, or the block's field the path names.",
    ),
    "block-format": entry(
      "critical",
      "A format the block gives cannot be used, such as currency without a known currency code, or a pair with both a number and a date format.",
      "Correct the format the message names.",
      { see: "reference/formats.md" },
    ),
    "block-image": entry(
      "critical",
      "An image is not the type it declares, or a drawing holds what a report does not take.",
      "Send the image in the type it declares, and leave out of a drawing what a report does not take.",
      { see: "concepts/svg.md" },
    ),
    "block-too-large": entry(
      "critical",
      "A block shows more rows, columns or cells, makes more HTML, or holds a larger image or drawing than its own limit, or a pivot needs more than a limit of pivotkit's.",
      "Show less, such as fewer rows with a table's `limit`, or ask the operator to raise that limit of the block.",
      { see: "concepts/limits.md#the-limits-of-each-block" },
    ),
    "block-view": entry(
      "critical",
      "A pivot's view has an issue pivotkit counts as an error. `issues` lists each with its code and path.",
      "Fix each issue at its path; pivotkit's docs explain the codes.",
    ),
    "block-column-case": entry(
      "critical",
      "A pivot's data set has column names that differ only in case, which a pivot reads as one.",
      "Rename one of the columns.",
    ),
    "chart-shape": entry(
      "critical",
      "A chart of a type that does not exist, or with a field that is missing or wrong.",
      "Correct the field the message names.",
      { see: "concepts/charts.md#limits" },
    ),
    "chart-value": entry(
      "critical",
      "A chart value that is no finite number, is too large or too small to draw, or cannot be laid out. Or a min or max cannot hold the chart, such as a min above 0 on bars.",
      "Fix the value in the data set, or show it in a table. For an end, fix min or max in the block.",
      { see: "concepts/charts.md#limits" },
    ),
    "chart-label-too-long": overLimit(
      "A title, label, category or series name of a chart is over its limit.",
      ["Shorten the name"],
      "limits.chart.labelLength",
      { see: "concepts/charts.md#limits" },
    ),
    "chart-too-many-series": overLimit(
      "A chart has more series than its limit.",
      ["Show fewer series"],
      "limits.chart.series",
      {
        see: "concepts/charts.md#limits",
      },
    ),
    "chart-too-many-categories": overLimit(
      "A chart has more categories or slices than its limit.",
      ["Show fewer categories, such as weeks instead of days"],
      "limits.chart.categories",
      { see: "concepts/charts.md#limits" },
    ),
    "chart-too-many-values": overLimit(
      "A chart has more values than its limit.",
      ["Show fewer series or categories"],
      "limits.chart.values",
      {
        see: "concepts/charts.md#limits",
      },
    ),
    "chart-option": entry(
      "critical",
      "The chart's width or height is outside 36 to 1200 `pt`. A chart takes its width from the text width of the page, and its height from its width, so the design's page is too narrow for it or its margins are too wide. For a chart drawn from code, it can also be a limit or an id the SVG cannot use.",
      "Make `page.width` larger or `page.margin.inside` and `page.margin.outside` smaller in the design, so that a line, bar or heatmap chart has at least 64 `pt` of width and a pie or gauge 36 `pt`.",
      { see: "concepts/charts.md#limits" },
    ),
    "chart-design": entry(
      "critical",
      "The design of the template has a token the chart cannot use: a colour with alpha, a list of font names over 200 characters, or a length beyond 1000 `px`.",
      "Give the token an opaque colour, fewer font names or a length up to 1000 `px`.",
      { see: "concepts/charts.md#design" },
    ),
    "chart-output-too-large": overLimit(
      "A chart's SVG is over its limit.",
      ["Show fewer values or shorter labels"],
      "limits.chart.outputBytes",
      {
        see: "concepts/charts.md#limits",
      },
    ),
    "text-source-too-large": overLimit(
      "A text block's source is over its limit.",
      ["Split the text into several blocks"],
      "limits.text.sourceBytes",
      { see: "concepts/text.md#limits" },
    ),
    "text-output-too-large": overLimit(
      "A text block's HTML is over its limit.",
      ["Split the text", "use fewer link references"],
      "limits.text.outputBytes",
      {
        see: "concepts/text.md#limits",
      },
    ),
    "text-table-too-large": overLimit(
      "A table in a text block is over its limit.",
      [
        "Show the table as a table block of a data set",
        "leave a blank line after a Markdown table, since text right below it counts as rows",
      ],
      "limits.text.tableCells",
      { see: "concepts/text.md#limits" },
    ),
    "text-nesting-too-deep": overLimit(
      "A text block nests its elements deeper than its limit.",
      ["Nest lists and quotes less deeply"],
      "limits.text.nestingDepth",
      { see: "concepts/text.md#limits" },
    ),
    "text-too-complex": entry(
      "critical",
      "An HTML element in a text block has more than 1,000 attributes, or the text has more than 1,000 `option` and `slot` elements. The limit is fixed.",
      "Remove what a report does not print, such as selection lists and most attributes.",
      { see: "concepts/text.md#limits" },
    ),
    "diagram-design": entry(
      "critical",
      "The design of the template has a token a diagram cannot use: a colour with alpha, a list of font names over 200 characters, or a length beyond 1000 `px`.",
      "Give the token an opaque colour, fewer font names or a length up to 1000 `px`.",
      { see: "concepts/diagrams.md#the-design" },
    ),
    "diagram-source-too-large": overLimit(
      "A diagram's source is over its limit.",
      ["Split the diagram in two"],
      "limits.diagram.sourceBytes",
      { see: "concepts/diagrams.md#limits" },
    ),
    "diagram-too-many-edges": overLimit(
      "A diagram has more edges than its limit. The connections of other kinds count too, such as the messages of a sequence diagram.",
      ["Split the diagram in two"],
      "limits.diagram.edges",
      { see: "concepts/diagrams.md#limits" },
    ),
    "diagram-output-too-large": overLimit(
      "A diagram's SVG is over its limit.",
      ["Draw a smaller diagram"],
      "limits.diagram.outputBytes",
      {
        see: "concepts/diagrams.md#limits",
      },
    ),
    "diagram-timeout": overLimit(
      "Drawing a diagram took longer than its limit.",
      ["Draw a smaller diagram", "split it in two"],
      "limits.diagram.timeMs",
      { see: "concepts/diagrams.md#limits" },
    ),
    "diagram-syntax": entry(
      "critical",
      "Mermaid cannot read a diagram's source. The message names the line when Mermaid does.",
      "Fix the source at that line.",
      { see: "concepts/diagrams.md" },
    ),
    "diagram-content": entry(
      "critical",
      "A diagram's SVG holds something a report does not take, such as an image from an address. Or the diagram is too large for Mermaid or the SVG check, such as over 100 levels of nesting or 50,000 pixels on a side.",
      "Leave out image addresses from the diagram. A diagram that large, such as a chain of 1,000 steps, is split in two; no setting raises these limits.",
      { see: "concepts/diagrams.md#what-a-diagram-can-and-cannot-do" },
    ),
    // the drawing page failed, as print-crash's print page does: Pagestone's own page, so a fault,
    // and a later render may succeed (#647)
    "diagram-aborted": entry(
      "fault",
      "The page that drew a diagram crashed or navigated away.",
      "Render again later; if it stays, simplify the diagram or ask the operator to check the server's log.",
      { see: "concepts/diagrams.md#limits" },
    ),
  },
  ENGINE_ANSWERS,
);
