import type { ComponentType, SVGProps } from 'react';

/**
 * Собственный геометрический набор: 16×16, stroke 1.5, квадратные концы.
 * Формы читаются как часть продукта: папка с уголком, лист с загнутым углом,
 * ромб-тег, сетка-календарь, три узла-граф, замок с дугой.
 */
type IconProps = Omit<SVGProps<SVGSVGElement>, 'width' | 'height'> & {
  size?: number;
};

function Glyph({ size = 16, children, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export function MarkIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.25 2.25h11.5v11.5H2.25z" />
      <path d="M2.25 2.25h5.5v5.5h-5.5z" fill="currentColor" stroke="none" />
    </Glyph>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />
    </Glyph>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <circle cx="6.75" cy="6.75" r="4.25" />
      <path d="M10 10l4 4" />
    </Glyph>
  );
}

export function BookmarkIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M4 2.25h8v11.5L8 10.4 4 13.75z" />
    </Glyph>
  );
}

export function ThemeIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 2.5a5.5 5.5 0 010 11z" fill="currentColor" stroke="none" />
    </Glyph>
  );
}

export function SettingsIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2 4.25h12M2 8h12M2 11.75h12" />
      <path d="M4.5 2.75h2.5v3H4.5zM9 6.5h2.5v3H9zM5.75 10.25h2.5v3h-2.5z" fill="currentColor" stroke="none" />
    </Glyph>
  );
}

export function PanelRightIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.25 2.75h11.5v10.5H2.25z" />
      <path d="M10.25 2.75v10.5" />
    </Glyph>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M1.75 3.75h4.5L7.5 5.25h6.75v7.5H1.75z" />
      <path d="M11.25 5.25v3l1-.85 1 .85v-3" />
    </Glyph>
  );
}

export function FolderOpenIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M1.75 3.75h4.5L7.5 5.25h6.75v2.25" />
      <path d="M1.75 12.75V3.75M1.75 12.75l1.9-5.25h11.6l-1.9 5.25z" />
    </Glyph>
  );
}

export function NoteIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.5 1.75h6l3 3v9.5h-9z" />
      <path d="M9.5 1.75v3h3M5.5 8h5M5.5 10.5h5" />
    </Glyph>
  );
}

export function NotePlusIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.5 1.75h6l3 3v9.5h-9z" />
      <path d="M9.5 1.75v3h3M8 7.25v4M6 9.25h4" />
    </Glyph>
  );
}

export function FolderPlusIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M1.75 3.75h4.5L7.5 5.25h6.75v7.5H1.75z" />
      <path d="M8 7v4M6 9h4" />
    </Glyph>
  );
}

export function PdfIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.5 1.75h6l3 3v9.5h-9z" />
      <path d="M9.5 1.75v3h3" />
      <text
        x="8"
        y="12.4"
        textAnchor="middle"
        fontSize="5.4"
        fontFamily="inherit"
        fill="currentColor"
        stroke="none"
      >
        PDF
      </text>
    </Glyph>
  );
}

export function DocxIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.5 1.75h6l3 3v9.5h-9z" />
      <path d="M9.5 1.75v3h3" />
      <text
        x="8"
        y="12.4"
        textAnchor="middle"
        fontSize="5.4"
        fontFamily="inherit"
        fill="currentColor"
        stroke="none"
      >
        DOC
      </text>
    </Glyph>
  );
}

export function XlsxIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.5 1.75h6l3 3v9.5h-9z" />
      <path d="M9.5 1.75v3h3" />
      <text
        x="8"
        y="12.4"
        textAnchor="middle"
        fontSize="5.4"
        fontFamily="inherit"
        fill="currentColor"
        stroke="none"
      >
        XLS
      </text>
    </Glyph>
  );
}

export function ImageIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.25 2.75h11.5v10.5H2.25z" />
      <circle cx="5.75" cy="6" r="1.15" />
      <path d="M2.5 11.25l3.4-3.1 2.7 2.35 1.9-1.6 2.9 2.35" />
    </Glyph>
  );
}

export function FileIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.5 1.75h6l3 3v9.5h-9z" />
      <path d="M9.5 1.75v3h3" />
    </Glyph>
  );
}

export function TagIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M8 1.75L14.25 8 8 14.25 1.75 8z" />
      <path d="M8 5.5L10.5 8 8 10.5 5.5 8z" />
    </Glyph>
  );
}

export function CalendarIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.25 3.5h11.5v10.5H2.25z" />
      <path d="M2.25 6.5h11.5M6.1 6.5v7.5M9.9 6.5v7.5M2.25 10.25h11.5" />
      <path d="M4.75 1.75v2M11.25 1.75v2" />
    </Glyph>
  );
}

export function GraphIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <circle cx="3.25" cy="12" r="1.6" />
      <circle cx="8" cy="3.75" r="1.6" />
      <circle cx="12.75" cy="10.25" r="1.6" />
      <path d="M4.55 10.85l2.6-5.35M9.1 4.6l2.55 4.35M4.8 11.55l6.4-.95" />
    </Glyph>
  );
}

export function LockIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.25 7.25h9.5v6.5h-9.5z" />
      <path d="M5.5 7.25V5.5a2.5 2.5 0 015 0v1.75M8 9.5v2" />
    </Glyph>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M8 2.75v10.5M2.75 8h10.5" />
    </Glyph>
  );
}

export function MinusIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.75 8h10.5" />
    </Glyph>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
    </Glyph>
  );
}

export function SortAscIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.5 4.25h8M2.5 8h5.5M2.5 11.75h3" />
      <path d="M12.5 12.5V3.5M10.5 5.5l2-2 2 2" />
    </Glyph>
  );
}

export function SortDescIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.5 4.25h3M2.5 8h5.5M2.5 11.75h8" />
      <path d="M12.5 3.5v9M10.5 10.5l2 2 2-2" />
    </Glyph>
  );
}

export function CollapseIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M4 6.25L8 3.25l4 3M4 10.25l4-3 4 3M2.5 13.25h11" />
    </Glyph>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M6 3.5L10.5 8 6 12.5" />
    </Glyph>
  );
}

export function ChevronDownIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.5 6L8 10.5 12.5 6" />
    </Glyph>
  );
}

export function ChevronUpIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M3.5 10L8 5.5 12.5 10" />
    </Glyph>
  );
}

export function UpdateIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M8 2.5v7" />
      <path d="M5 6.5l3 3 3-3" />
      <path d="M3 11v2.5h10V11" />
    </Glyph>
  );
}

export function MoreIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.75 7h1.5v2h-1.5zM7.25 7h1.5v2h-1.5zM11.75 7h1.5v2h-1.5z" fill="currentColor" stroke="none" />
    </Glyph>
  );
}

export function CopyIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M5.5 5.5h8v8h-8z" />
      <path d="M10.5 3.5h-7v7" />
    </Glyph>
  );
}

export function TrashIcon(props: IconProps) {
  return (
    <Glyph {...props}>
      <path d="M2.75 4.25h10.5M6 4.25V2.5h4v1.75M4 4.25l.75 9.25h6.5L12 4.25" />
    </Glyph>
  );
}

const EXT_ICONS: Record<string, ComponentType<IconProps>> = {
  md: NoteIcon,
  markdown: NoteIcon,
  pdf: PdfIcon,
  doc: DocxIcon,
  docx: DocxIcon,
  xls: XlsxIcon,
  xlsx: XlsxIcon,
  png: ImageIcon,
  jpg: ImageIcon,
  jpeg: ImageIcon,
  gif: ImageIcon,
  webp: ImageIcon,
  avif: ImageIcon,
  svg: ImageIcon,
};

/** Иконка по расширению: документы, изображения, всё остальное. */
export function FileTypeIcon({ path, ...rest }: IconProps & { path: string }) {
  const ext = path.toLowerCase().split('.').pop() ?? '';
  const GlyphIcon = EXT_ICONS[ext] ?? FileIcon;
  return <GlyphIcon {...rest} />;
}
