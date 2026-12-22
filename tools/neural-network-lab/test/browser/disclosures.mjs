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

export async function openInteraction(page, section) {
  const interaction=page.locator('.interaction-panel > details');
  if(!await interaction.evaluate(element=>element.open))await interaction.locator(':scope > summary').click();
  const details=page.locator(`.interaction-section[data-interaction-section="${section}"]`);
  if(!await details.evaluate(element=>element.open))await details.locator(':scope > summary').click();
}

// Assert native keyboard reachability without pinning the number of controls
// introduced by later product packages. No programmatic focus or app mutation.
export async function tabToControl(page,control,limit=32,key='Tab'){
 for(let i=0;i<=limit;i++){if(await control.evaluate(el=>el===document.activeElement))return i;if(i<limit)await page.keyboard.press(key);}
 throw new Error('Control was not reached by native Tab: '+await control.evaluate(el=>el.getAttribute('aria-label')||el.textContent));
}
