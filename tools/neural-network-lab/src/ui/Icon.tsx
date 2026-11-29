const paths = {
  brand: <><path d="M2.5 12h15M7 3v14m-4-2c4.5 0 5.5-10 9-10 2 0 3.5 2.5 5 2.5" /></>,
  settings: <><path d="M3 5h6m4 0h4M3 10h2m4 0h8M3 15h8m4 0h2" /><circle cx="11" cy="5" r="2" /><circle cx="7" cy="10" r="2" /><circle cx="13" cy="15" r="2" /></>,
  file: <><path d="M5 2.5h6.5L15 6v11.5H5zM11 2.5V7h4M8 10h4m-4 3h4" /></>,
  library: <><path d="M3 4h3.5v12H3zm4 0h3.5v12H7zm4.5 1 3.2-1 3.1 11.4-3.2 1zM2 17h16" /></>,
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return <svg className="ui-icon" aria-hidden="true" focusable="false" viewBox="0 0 20 20"
    fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
