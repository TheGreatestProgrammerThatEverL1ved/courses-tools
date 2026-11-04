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

export async function chooseTheme(page,theme){
 const control=page.locator('.theme-control select');await reveal(control);await control.selectOption(theme);
 const menu=page.locator('.header-menu').filter({has:control});
 if(await menu.evaluate(el=>el.open))await menu.locator(':scope > summary').click();
}
export async function exportDemonstration(page){
 const button=page.getByRole('button',{name:'Експортувати демонстрацію',exact:true,includeHidden:true});
 await reveal(button);await button.click();
}
