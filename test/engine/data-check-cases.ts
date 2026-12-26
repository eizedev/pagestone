// Requests whose data is incomplete, with the problem every interface must answer: one code, path
// and message for the command line (test/cli), REST and MCP (test/server).

/** A value of the data, which no answer may hold. */
export const VALUE = "Vx9pLt";

const request = (minRows: number, content: string) => ({
  schemaVersion: 1,
  report: { schemaVersion: 1, sections: [{ blocks: [{ type: "table", data: "sales" }] }] },
  data: [
    {
      name: "sales",
      format: "csv",
      minRows,
      types: [{ column: "amount", type: "number", required: true }],
      content,
    },
  ],
});

export const INCOMPLETE = [
  {
    code: "data-value-missing",
    path: "/data/0",
    message: "row 2, line 3, column 2: The column is declared as required; the value is blank.",
    request: request(1, `region,amount\n${VALUE},1\n${VALUE},\n`),
  },
  {
    code: "data-too-few-rows",
    path: "/data/0",
    message: "The data has 1 row; the data set requires at least 28.",
    request: request(28, `region,amount\n${VALUE},1\n`),
  },
];
