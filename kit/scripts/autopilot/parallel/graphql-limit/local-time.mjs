// A reset time worded for a person: the local time of the machine, with the value as given in brackets.

const two = (number) => String(number).padStart(2, '0');

export function localTime(date) {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

export function resetAtText(value) {
  const at = new Date(Date.parse(value));
  return Number.isNaN(at.getTime()) ? String(value) : `${localTime(at)} (${value})`;
}
