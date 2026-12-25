import {
  cleanBatch,
  findProblems,
  ImportError,
  type Batch,
  type Payout,
  type Result,
  type Sale,
  explain,
  resultId,
} from "./match.ts";

export const MAX_BYTES = 5_000_000;

/** Check a file by name and size before reading any of it. Returns "" when it is fine. */
export function checkFile({ name, size }: { name: string; size: number }) {
  if (!/\.csv$/i.test(name))
    return `${name} is not a .csv file. In a spreadsheet, use "Save as" and choose CSV.`;
  if (size === 0) return `${name} is empty.`;
  if (size > MAX_BYTES) return `${name} is over the limit of 5 MB.`;
  return "";
}

type Line = { line: number; cells: string[] };

/** Split CSV text into cells. Handles quoted cells, doubled quotes and Windows line ends. */
export function splitCsv(text: string): Line[] {
  const lines: Line[] = [];
  let cells: string[] = [];
  let cell = "";
  // True while the cell holds only white space. A flag, because trimming the whole
  // cell at every quotation mark would make long cells very slow.
  let blank = true;
  let quoted = false;
  let line = 1;
  let start = 1;
  const add = (char: string) => {
    cell += char;
    if (blank && char.trim() !== "") blank = false;
  };
  const endCell = () => {
    cells.push(cell);
    cell = "";
    blank = true;
  };
  const endLine = () => {
    endCell();
    // A blank line is not a row.
    if (cells.some((c) => c.trim() !== "")) lines.push({ line: start, cells });
    cells = [];
  };
  const input = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (char === "\n") line++;
    if (quoted) {
      if (char !== '"') add(char);
      else if (input[i + 1] === '"') {
        add('"');
        i++;
      } else quoted = false;
    } else if (char === '"' && blank) {
      cell = "";
      quoted = true;
    } else if (char === ",") {
      endCell();
    } else if (char === "\n") {
      endLine();
      start = line;
    } else add(char);
  }
  if (quoted)
    throw new Error(`line ${start}: a quotation mark is never closed.`);
  endLine();
  return lines;
}

/** "45000" and "45,000" are whole shillings. Anything else becomes NaN and is refused later. */
function readMoney(text: string) {
  return /^(\d+|\d{1,3}(,\d{3})+)$/.test(text)
    ? Number(text.replaceAll(",", ""))
    : NaN;
}

function readFile(text: string, kind: "sales" | "payouts") {
  const file = kind === "sales" ? "Till receipts" : "Payout statement";
  const wanted = ["id", "date", "reference", "amount"];
  if (kind === "payouts") wanted.push("fee");
  let lines: Line[];
  try {
    lines = splitCsv(text);
  } catch (error) {
    return { rows: [], problems: [`${file}, ${(error as Error).message}`] };
  }
  const [head, ...body] = lines;
  if (!head) return { rows: [], problems: [`${file}: the file is empty.`] };
  const columns = head.cells.map((c) => c.trim().toLowerCase());
  const missing = wanted.filter((name) => !columns.includes(name));
  const repeated = wanted.filter(
    (name) => columns.indexOf(name) !== columns.lastIndexOf(name),
  );
  if (missing.length || repeated.length)
    return {
      rows: [],
      problems: [
        missing.length
          ? `${file}: the first line has no column called ${missing.join(", ")}. It needs ${wanted.join(", ")}, separated by commas.`
          : `${file}: the column ${repeated.join(", ")} appears more than once.`,
      ],
    };
  if (kind === "sales" && columns.includes("fee"))
    return {
      rows: [],
      problems: [
        `${file}: this file has a fee column, so it looks like the payout statement. Are the two files swapped?`,
      ],
    };
  const problems: string[] = [];
  const rows = body.map(({ line, cells }) => {
    if (cells.length !== columns.length)
      problems.push(
        `${file}, line ${line}: found ${cells.length} cells but the first line has ${columns.length} columns.`,
      );
    const get = (name: string) => (cells[columns.indexOf(name)] ?? "").trim();
    const row = {
      id: get("id"),
      date: get("date"),
      reference: get("reference"),
      amount: readMoney(get("amount")),
    };
    return kind === "sales" ? row : { ...row, fee: readMoney(get("fee")) };
  });
  // A row with the wrong number of cells would only repeat the same news, so stop there.
  if (!problems.length)
    problems.push(...findProblems(rows, kind, (i) => `line ${body[i].line}`));
  return { rows, problems };
}

/**
 * Read both files or refuse both. Skipping only the bad rows would be worse than
 * stopping: a skipped sale would show up as a payout with no sale behind it.
 */
export function readCsvFiles(receipts: string, statement: string): Batch {
  const sales = readFile(receipts, "sales");
  const payouts = readFile(statement, "payouts");
  const problems = [...sales.problems, ...payouts.problems];
  if (!problems.length && !sales.rows.length && !payouts.rows.length)
    problems.push("Both files have a header line but no rows.");
  if (problems.length) throw new ImportError(problems);
  return cleanBatch({
    sales: sales.rows as Sale[],
    payouts: payouts.rows as Payout[],
  });
}

/** Write the results as CSV so they open in a spreadsheet. */
export function writeResults(rows: Result[], followUp: Set<string>) {
  const quote = (value: string | number) => {
    // A spreadsheet would run text such as -2-3 as a formula. An apostrophe keeps it as text.
    const text =
      typeof value === "string" && /^[=+\-@\t\r]/.test(value)
        ? "'" + value
        : String(value);
    return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const lines: (string | number)[][] = [
    ["reference", "result", "sale", "fee", "payout", "difference", "follow_up", "explanation"],
    ...rows.map((r) => [
      r.reference,
      r.status,
      r.sale,
      r.fee,
      r.payout,
      r.difference,
      followUp.has(resultId(r)) ? "yes" : "no",
      explain(r),
    ]),
  ];
  return lines.map((cells) => cells.map(quote).join(",")).join("\n") + "\n";
}
