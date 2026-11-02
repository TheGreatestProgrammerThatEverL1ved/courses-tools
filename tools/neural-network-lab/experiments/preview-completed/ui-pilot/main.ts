import { pilot } from './registry.ts';
(window as any).__g1Pilot=pilot;
const label=document.createElement('label');label.textContent='Тестовий режим ';
const select=document.createElement('select');select.id='g1r-mode';select.setAttribute('aria-label','Тестовий режим B або G1-R');
for(const mode of ['B','G1-R']) {const option=document.createElement('option');option.value=option.textContent=mode;select.append(option);}
label.append(select);document.getElementById('recorder-bar')!.append(label);
const note=document.createElement('span');note.textContent='UI-пілот; performance no-go';document.getElementById('recorder-bar')!.append(note);
const sync=()=>{select.value=pilot.mode;select.disabled=!pilot.canSwitch();};
select.onchange=()=>{pilot.setMode(select.value as any);sync();};
pilot.onChange(sync);sync();
