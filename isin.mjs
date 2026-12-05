export function validIsin(value) {
  if (!/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(value ?? '')) return false;
  const digits = value.replace(/[A-Z]/g, letter => String(letter.charCodeAt(0) - 55));
  let sum = 0;
  for (let index = digits.length - 1; index >= 0; index--) {
    const digit = Number(digits[index]);
    const weighted = (digits.length - index) % 2 === 0 ? digit * 2 : digit;
    sum += weighted > 9 ? weighted - 9 : weighted;
  }
  return sum % 10 === 0;
}
