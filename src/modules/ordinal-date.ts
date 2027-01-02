interface OrdinalDateOptions {
  month: "long" | "short";
  dayFirst?: boolean;
}

export function ordinalDate(isoDate: string, options: OrdinalDateOptions): DocumentFragment {
  const fragment = document.createDocumentFragment();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    fragment.append(document.createTextNode(isoDate));
    return fragment;
  }

  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    fragment.append(document.createTextNode(isoDate));
    return fragment;
  }

  const suffix = day % 100 >= 11 && day % 100 <= 13
    ? "th"
    : ({ 1: "st", 2: "nd", 3: "rd" }[day % 10] ?? "th");
  const monthName = new Intl.DateTimeFormat("en", {
    month: options.month,
    timeZone: "UTC",
  }).format(date);
  const dayNode = document.createTextNode(String(day));
  const suffixNode = document.createElement("sup");
  suffixNode.textContent = suffix;

  if (options.dayFirst) {
    fragment.append(dayNode, suffixNode, document.createTextNode(` ${monthName}, ${year}`));
  } else {
    fragment.append(document.createTextNode(`${monthName} `), dayNode, suffixNode, document.createTextNode(`, ${year}`));
  }
  return fragment;
}
