const PATHS: Record<string, string> = {
  cam: 'M4 8h3l1.5-2h7L17 8h3v11H4z M12 9.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7z',
  search: 'M11 5a6 6 0 100 12 6 6 0 000-12z M20 20l-4.5-4.5',
  back: 'M15 5l-7 7 7 7',
  img: 'M6 5h12a2 2 0 012 2v10a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2z M9 10a1.5 1.5 0 100 .01 M5 17l5-5 4 4 2-2 3 3',
  x: 'M6 6l12 12M18 6L6 18',
  flip: 'M4 8a8 8 0 0114-3l2 2M20 16a8 8 0 01-14 3l-2-2M20 4v4h-4M4 20v-4h4',
};
export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="ic" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
