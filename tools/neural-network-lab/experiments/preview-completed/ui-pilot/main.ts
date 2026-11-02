import { pilot, modes } from './registry.ts';
(window as any).__g1Pilot=pilot;
const label=document.createElement('label');label.textContent='Тестовий режим ';
const select=document.createElement('select');select.id='g1r-mode';select.setAttribute('aria-label','Тестовий режим B, G1-R або G2');
for(const mode of modes) {const option=document.createElement('option');option.value=option.textContent=mode;select.append(option);}
label.append(select);document.getElementById('recorder-bar')!.append(label);
const note=document.createElement('span');note.textContent='UI-пілот; performance no-go';document.getElementById('recorder-bar')!.append(note);
const sync=()=>{select.value=pilot.mode;select.disabled=!pilot.canSwitch();};
select.onchange=()=>{pilot.setMode(select.value as any);sync();};
pilot.onChange(sync);sync();
