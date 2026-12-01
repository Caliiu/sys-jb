import type { SVGProps } from 'react';

/*
 * Marca Bravo Loterias (vetor de BravoLoterias/bravo-loterias.svg), desenhada com currentColor: a cor vem da classe de
 * texto (escura no claro, branca no escuro ou sobre fundo escuro).
 */

/** Uma folha do trevo; as quatro são a mesma folha girada em torno do centro (159, 159). */
const LEAF =
  'M 149,149 H 66 C 39,149 27,139 27,120 C 27,101 44,89 67,93 C 61,69 74,49 94,49 C 115,49 130,65 130,85 V 149';

function Clover() {
  return (
    <g
      fill="none"
      stroke="currentColor"
      strokeWidth={20}
      strokeLinejoin="round"
      strokeLinecap="round"
      transform="translate(0 14)"
    >
      {[0, 90, 180, 270].map((angle) => (
        <path key={angle} d={LEAF} transform={`rotate(${angle} 159 159)`} />
      ))}
    </g>
  );
}

/** Só o trevo (quadrado), para fundos de destaque. */
export function BravoClover({ title, ...props }: SVGProps<SVGSVGElement> & { title?: string }) {
  return (
    <svg viewBox="12 26 294 294" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} {...props}>
      {title && <title>{title}</title>}
      <Clover />
    </svg>
  );
}

/** Logo completo: trevo + "bravo" + "LOTERIAS". */
export function BravoLogo({ title = 'Bravo Loterias', ...props }: SVGProps<SVGSVGElement> & { title?: string }) {
  return (
    <svg viewBox="0 0 1000 360" role="img" {...props}>
      <title>{title}</title>
      <Clover />
      <g fill="currentColor">
        <g transform="translate(368 21) scale(0.68337 0.91)">
          <path
            fillRule="evenodd"
            d="M0 0 H68 V77 C82 65 95 61 112 61 C153 61 181 93 181 137 C181 181 154 211 112 211 C92 211 77 204 65 192 V205 H0 V174 H12 V31 H0 Z M65 137 A28 28 0 1 0 121 137 A28 28 0 1 0 65 137 Z"
          />
          <path d="M187 67 H254 V88 C266 69 283 60 307 64 V119 C279 110 258 119 258 145 V174 H273 V205 H187 V174 H199 V98 H187 Z" />
          <path
            transform="translate(32 0)"
            fillRule="evenodd"
            d="M395 73 V67 H455 V174 H467 V205 H401 V190 C389 204 373 211 353 211 C312 211 287 180 287 137 C287 93 314 61 354 61 C372 61 386 66 395 73 Z M343 137 A28 28 0 1 0 399 137 A28 28 0 1 0 343 137 Z"
          />
          <path
            transform="translate(50 0)"
            d="M463 67 H545 V98 H533 L555 155 L577 98 H565 V67 H644 V98 H632 L587 205 H522 L476 98 H463 Z"
          />
          <path
            transform="translate(72 0)"
            fillRule="evenodd"
            d="M723 61 C772 61 806 91 806 136 C806 182 772 211 723 211 C674 211 640 182 640 136 C640 91 674 61 723 61 Z M696 136 A27 28 0 1 0 750 136 A27 28 0 1 0 696 136 Z"
          />
        </g>
        <g transform="translate(357.398 320.318) scale(0.1395 -0.12941)">
          <path d="M76 0H456V67H150V739H76Z" />
          <path
            transform="translate(467 0)"
            d="M435 752C223 752 44 579 44 374C44 159 218 -13 436 -13C649 -13 825 160 825 369C825 580 649 752 435 752ZM435 684C608 684 750 541 750 368C750 197 607 55 436 55C260 55 119 197 119 372C119 541 264 684 435 684Z"
          />
          <path transform="translate(1341 0)" d="M176 0H250V672H419V739H7V672H176Z" />
          <path transform="translate(1772 0)" d="M76 0H480V67H150V340H469V407H150V672H480V739H76Z" />
          <path
            transform="translate(2313 0)"
            d="M359 276C501 291 577 369 577 502C577 594 538 664 466 703C420 728 357 739 259 739H76V0H150V672H254C332 672 384 664 424 645C474 621 502 571 502 504C502 420 464 367 390 348C355 339 307 335 225 335L474 0H566Z"
          />
          <path transform="translate(2925 0)" d="M76 0H150V739H76Z" />
          <path
            transform="translate(3156 0)"
            d="M11 0H89L197 249H541L648 0H729L411 739H328ZM225 316 370 655 512 316Z"
          />
          <path
            transform="translate(3901 0)"
            d="M22 207C29 74 120 -13 253 -13C381 -13 476 80 476 206C476 271 449 329 403 364C372 386 341 400 265 423C198 443 176 452 156 469C135 488 121 521 121 555C121 630 175 684 249 684C324 684 375 633 381 552H458C455 672 372 752 251 752C132 752 46 669 46 553C46 502 65 453 98 422C127 394 149 384 236 356C294 339 326 325 351 308C383 285 401 247 401 202C401 117 340 55 255 55C208 55 163 76 136 110C115 136 106 161 101 207Z"
          />
        </g>
      </g>
    </svg>
  );
}
