/**
 * Locally bundled Arabic fonts used by financial and administrative report output.
 * The same declarations are injected into standalone print/PDF documents so they
 * render consistently without requesting fonts from external services.
 */
/** Font family for official Arabic headings, report titles, and table headers. */
export const reportHeadingFontStack = '"Cairo", Tahoma, Arial, sans-serif';

/** Font family for table data, numeric values, and ordinary report text. */
export const reportDataFontStack =
  '"IBM Plex Sans Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif';

/**
 * Backwards-compatible stack for print paths that have not migrated to the
 * heading/data split yet.
 */
export const reportArabicFontStack =
  '"IBM Plex Sans Arabic", "Noto Sans Arabic", "Noto Naskh Arabic", "Cairo", Tahoma, Arial, sans-serif';

export const reportArabicFontFacesCss = `
  @font-face {
    font-family: "Cairo";
    src: url("/fonts/Cairo-Variable.ttf") format("truetype");
    font-style: normal;
    font-weight: 100 900;
    font-display: swap;
  }

  @font-face {
    font-family: "Mohammad Bold Art 1";
    src: url("/fonts/mohammad-bold-art-1.ttf") format("truetype");
    font-style: normal;
    font-weight: 400;
    font-display: swap;
  }

  @font-face {
    font-family: "Mohanad Bold Arabic";
    src: url("/fonts/mohanad-bold-arabic.ttf") format("truetype");
    font-style: normal;
    font-weight: 400 900;
    font-display: swap;
  }

  @font-face {
    font-family: "Al Qabas Bold";
    src: url("/fonts/alqabas-bold.ttf") format("truetype");
    font-style: normal;
    font-weight: 700;
    font-display: swap;
  }

  @font-face {
    font-family: "IBM Plex Sans Arabic";
    src: url("/fonts/IBMPlexSansArabic-Regular.woff2") format("woff2");
    font-style: normal;
    font-weight: 400;
    font-display: swap;
  }
  @font-face {
    font-family: "IBM Plex Sans Arabic";
    src: url("/fonts/IBMPlexSansArabic-Medium.woff2") format("woff2");
    font-style: normal;
    font-weight: 500;
    font-display: swap;
  }
  @font-face {
    font-family: "IBM Plex Sans Arabic";
    src: url("/fonts/IBMPlexSansArabic-SemiBold.woff2") format("woff2");
    font-style: normal;
    font-weight: 600;
    font-display: swap;
  }
  @font-face {
    font-family: "IBM Plex Sans Arabic";
    src: url("/fonts/IBMPlexSansArabic-Bold.woff2") format("woff2");
    font-style: normal;
    font-weight: 700;
    font-display: swap;
  }

  @font-face {
    font-family: "Noto Sans Arabic";
    src: url("/NotoSansArabic-Regular.ttf") format("truetype");
    font-style: normal;
    font-weight: 400;
    font-display: swap;
  }
  @font-face {
    font-family: "Noto Sans Arabic";
    src: url("/NotoSansArabic-SemiBold.ttf") format("truetype");
    font-style: normal;
    font-weight: 600;
    font-display: swap;
  }

  @font-face {
    font-family: "Noto Naskh Arabic";
    src: url("/fonts/NotoNaskhArabic-Variable.ttf") format("truetype");
    font-style: normal;
    font-weight: 400 700;
    font-display: swap;
  }
`;
