export function jumpToCompanySection(document, id) {
  const target = document.getElementById(id);
  if (!target) return false;
  target.focus({ preventScroll: true });
  target.scrollIntoView();
  return true;
}
