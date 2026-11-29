import {useRef} from 'react';
import type {ReactNode,Ref} from 'react';
/** Native disclosure containing ordinary controls, with Escape and focus exit. */
export function HeaderMenu({label,icon,children,triggerRef}:{label:string;icon:ReactNode;children:ReactNode;triggerRef?:Ref<HTMLElement>}){
 const menu=useRef<HTMLDetailsElement>(null);
 return <details ref={menu} className="header-menu" onKeyDown={event=>{
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();event.currentTarget.open=false;event.currentTarget.querySelector('summary')?.focus();}
 }} onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))event.currentTarget.open=false;}}>
  <summary ref={triggerRef} aria-label={label} title={label}>{icon}<span className="header-action-label" aria-hidden="true">{label}</span></summary>
  <div className="header-menu-content">{children}</div>
 </details>;
}
