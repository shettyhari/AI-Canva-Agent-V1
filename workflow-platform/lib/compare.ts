// Conditions shared by the If node and connection filters. Safe for the browser.

export const OPERATORS = [
  { label: "equals", value: "equals", needsRight: true },
  { label: "does not equal", value: "notEquals", needsRight: true },
  { label: "contains", value: "contains", needsRight: true },
  { label: "does not contain", value: "notContains", needsRight: true },
  { label: "greater than", value: "gt", needsRight: true },
  { label: "less than", value: "lt", needsRight: true },
  { label: "exists / is not empty", value: "isNotEmpty", needsRight: false },
  { label: "does not exist / is empty", value: "isEmpty", needsRight: false },
  { label: "is true", value: "isTrue", needsRight: false },
  { label: "is false", value: "isFalse", needsRight: false },
];

export function compare(op: string, left: any, right: any): boolean {
  const num = (v: any) => (typeof v === "number" ? v : Number(v));
  const same = left == right || String(left) === String(right);
  const has = Array.isArray(left) ? left.map(String).includes(String(right)) : String(left ?? "").includes(String(right));
  switch (op) {
    case "equals": return same;
    case "notEquals": return !same;
    case "contains": return has;
    case "notContains": return !has;
    case "gt": return num(left) > num(right);
    case "lt": return num(left) < num(right);
    case "isEmpty":
      return left == null || left === "" || (Array.isArray(left) && !left.length) || (typeof left === "object" && !Object.keys(left).length);
    case "isNotEmpty": return !compare("isEmpty", left, right);
    case "isTrue": return left === true || left === "true";
    case "isFalse": return left === false || left === "false";
    default: throw new Error(`Unknown condition ${op}`);
  }
}
