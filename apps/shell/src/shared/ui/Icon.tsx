const paths = {
  plane: 'm3 10 18-7-6.5 18-3.8-7.7L3 10Zm7.7 3.3L21 3',
  chat: 'M20 11a8 8 0 0 1-8 8H9l-5 2 1.3-5A8 8 0 1 1 20 11Z',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 8 0 0 1 16 0',
  search: 'M16.5 10a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Zm-2 5 6 6',
  back: 'm14 5-7 7 7 7',
  check: 'm2 12 4 4L17 5m-6 10 2 2L23 7',
}
/** Рисует декоративную SVG-иконку заданного размера. Доступное имя задаёт содержащий её элемент управления. */
export function Icon({
  name,
  size = 22,
}: {
  name: keyof typeof paths
  size?: number
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  )
}
