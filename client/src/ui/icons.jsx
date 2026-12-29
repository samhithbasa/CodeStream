const icon = (paths, extra) => function Icon({ size = 18, className }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} {...extra}>
      {paths}
    </svg>
  );
};
export const Arrow = icon(<path d="M5 12h14M13 6l6 6-6 6" />);
export const Play = icon(<path d="M7 4.5v15l12-7.5z" fill="currentColor" />);
export const Stop = icon(<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" />);
export const Save = icon(<path d="M6 4h12v16l-6-4.5L6 20z" />);
export const Folder = icon(<path d="M3 7a2 2 0 0 1 2-2h4l2 2.5h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />);
export const Download = icon(<path d="M12 4v11M7.5 11 12 15.5 16.5 11M5 20h14" />);
export const Chat = icon(<path d="M20 12a7.5 7.5 0 0 1-7.5 7.5c-1.2 0-2.4-.3-3.4-.8L4 20l1.3-4.6A7.5 7.5 0 1 1 20 12z" />);
export const Sun = icon(<><circle cx="12" cy="12" r="4" /><path d="M12 3v1.5M12 19.5V21M3 12h1.5M19.5 12H21M5.6 5.6l1.1 1.1M17.3 17.3l1.1 1.1M5.6 18.4l1.1-1.1M17.3 6.7l1.1-1.1" /></>);
export const Moon = icon(<path d="M20 14.5A8.2 8.2 0 0 1 9.5 4a8.2 8.2 0 1 0 10.5 10.5z" />);
export const User = icon(<><circle cx="12" cy="8.5" r="3.7" /><path d="M5 20c.7-3.7 3.5-5.5 7-5.5s6.3 1.8 7 5.5" /></>);
export const Out = icon(<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 8l4 4-4 4M19 12H9" />);
export const Close = icon(<path d="M6 6l12 12M18 6 6 18" />);
export const Menu = icon(<path d="M4 8h16M4 16h16" />);
export const Eye = icon(<><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="3" /></>);
export const EyeOff = icon(<path d="M4 4l16 16M9.9 5.8A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.6 3.3M6.2 7.3A16 16 0 0 0 2.5 12S6 18.5 12 18.5c1.5 0 2.9-.4 4.1-1M10 10a3 3 0 0 0 4 4" />);
export const Share = icon(<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" />);
export const Trash = icon(<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5" />);
export const Pen = icon(<path d="M4 20l1-4.5L16 4.5 19.5 8 8.5 19z" />);
export const Copy = icon(<><rect x="8.5" y="8.5" width="11" height="11" rx="2" /><path d="M15.5 8.5V6.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h2" /></>);
export const Plane = icon(<path d="M21 3 3 10.5l7 3 3 7zM10 13.5 21 3" />);
export const Search = icon(<><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>);
export const Plus = icon(<path d="M12 5v14M5 12h14" />);
export const Refresh = icon(<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.4M19.5 4v4.5H15" />);
export const Expand = icon(<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />);
export const Image = icon(<><rect x="3.5" y="5" width="17" height="14" rx="2" /><circle cx="9" cy="10" r="1.6" /><path d="m4 17 5-4 3 2.5 3.5-3.5 5 4.5" /></>);
export const Alert = icon(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5v5.5M12 16.3v.1" /></>);
export const Tick = ({ size = 18 }) => (
  <svg className="tick" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
);
