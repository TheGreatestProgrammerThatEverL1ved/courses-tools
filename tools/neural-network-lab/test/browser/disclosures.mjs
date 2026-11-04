// Follow the same disclosure path as a user; never change the app's initial UI.
export async function reveal(control) {
  for (const details of await control.locator('xpath=ancestor::details').all()) {
    if (!await details.evaluate(el => el.open)) await details.locator(':scope > summary').click();
  }
  return control;
}
export async function rowMenu(row) {
  const details = row.locator(':scope > .item-menu');
  if (!await details.evaluate(el => el.open)) await details.locator(':scope > summary').click();
}
export async function preset(page, name) {
  const button = page.getByRole('button', { name, exact: true, includeHidden: true });
  await reveal(button); await button.click();
}
