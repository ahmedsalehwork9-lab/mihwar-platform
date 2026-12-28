// sharePdf.ts — HTML الطباعة → ملف PDF (A4) داخل المتصفح. html2canvas وjsPDF يُحمَّلان عند الحاجة فقط.
const A4_W = 794; // px عند 96dpi

export async function htmlToPdfBlob(html: string): Promise<Blob> {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("style", `position:fixed;left:-10000px;top:0;width:${A4_W}px;height:1123px;border:0;background:#fff;`);
  document.body.appendChild(iframe);
  try {
    const doc = iframe.contentDocument; if (!doc) throw new Error("no document");
    doc.open(); doc.write(html); doc.close();
    const fonts = (doc as Document & { fonts?: { ready: Promise<unknown> } }).fonts; if (fonts) await Promise.race([fonts.ready, new Promise((r) => setTimeout(r, 1500))]);
    await new Promise((r) => setTimeout(r, 200));
    const body = doc.body; const h = Math.max(body.scrollHeight, doc.documentElement.scrollHeight);
    iframe.style.height = `${h}px`;
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);
    const canvas = await html2canvas(body, { scale: 2, backgroundColor: "#ffffff", useCORS: true, windowWidth: A4_W, width: A4_W, height: h });
    const pdf = new jsPDF({ unit: "pt", format: "a4", orientation: "portrait" });
    const pw = pdf.internal.pageSize.getWidth(), ph = pdf.internal.pageSize.getHeight();
    const imgH = (canvas.height * pw) / canvas.width; const pageCanvasH = Math.floor((ph * canvas.width) / pw);
    let y = 0, first = true;
    while (y < canvas.height) {
      const sliceH = Math.min(pageCanvasH, canvas.height - y);
      const c = document.createElement("canvas"); c.width = canvas.width; c.height = sliceH;
      const ctx = c.getContext("2d"); if (!ctx) throw new Error("no canvas");
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(canvas, 0, y, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
      if (!first) pdf.addPage(); first = false;
      pdf.addImage(c.toDataURL("image/jpeg", 0.92), "JPEG", 0, 0, pw, (sliceH * pw) / canvas.width);
      y += sliceH;
    }
    void imgH;
    return pdf.output("blob");
  } finally { try { document.body.removeChild(iframe); } catch { /* ignore */ } }
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export function canShareFile(file: File): boolean {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  return typeof nav.share === "function" && typeof nav.canShare === "function" && nav.canShare({ files: [file] });
}
