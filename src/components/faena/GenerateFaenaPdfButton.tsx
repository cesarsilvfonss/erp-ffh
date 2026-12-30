"use client";

import { Download } from "lucide-react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export function GenerateFaenaPdfButton({
  slaughter,
  sequenceIndex = 1,
  totalSessions = 1,
}: {
  slaughter: any;
  sequenceIndex?: number;
  totalSessions?: number;
}) {
  const handleDownload = () => {
    try {
      const doc = new jsPDF();
      const batch = slaughter.batch;
      const provider = batch.provider;

      const isMulti = totalSessions > 1 || slaughter.isPartial;
      const sessionSuffix = isMulti
        ? ` · Faena #${sequenceIndex}${slaughter.isPartial ? " (Parcial)" : " (Final)"}`
        : "";

      // Colores
      const mainColor: [number, number, number] = [16, 185, 129]; // Emerald 500
      const darkColor: [number, number, number] = [24, 24, 27]; // Zinc 900

      // Header
      doc.setFillColor(mainColor[0], mainColor[1], mainColor[2]);
      doc.rect(0, 0, 210, 40, "F");

      doc.setTextColor(255, 255, 255);
      doc.setFontSize(22);
      doc.setFont("helvetica", "bold");
      doc.text("LIQUIDACIÓN DE FAENA", 105, 20, { align: "center" });
      doc.setFontSize(10);
      doc.setFont("helvetica", "normal");
      doc.text(
        `Lote Nº: ${batch.batchNumber.toString().padStart(4, "0")}${sessionSuffix} | Fecha de Faena: ${new Date(slaughter.date).toLocaleDateString()}`,
        105,
        30,
        { align: "center" }
      );

      // Proveedor
      doc.setTextColor(darkColor[0], darkColor[1], darkColor[2]);
      doc.setFontSize(12);
      doc.setFont("helvetica", "bold");
      doc.text("Datos del Proveedor", 14, 50);
      doc.setFontSize(10);
      doc.setFont("helvetica", "normal");
      doc.text(`Razón Social: ${provider.legalName}`, 14, 57);
      if (provider.ruc) doc.text(`RUC: ${provider.ruc}`, 14, 64);

      // Totales Comparativos (Peso Líquido Pagado vs Faena)
      const hasClosurePrices = Boolean(batch.closure?.prices?.length);
      const totalBoughtHeads = batch.details.reduce((acc: number, d: any) => acc + d.quantity, 0);
      const totalBoughtWeight = hasClosurePrices
        ? batch.closure.prices.reduce((acc: number, p: any) => acc + p.liquidWeight, 0)
        : batch.details.reduce((acc: number, d: any) => acc + d.netWeight, 0);

      const totalFaenaHeads = slaughter.details.length * 0.5;
      const totalFaenaWeight = slaughter.details.reduce((acc: number, d: any) => acc + d.weight, 0);

      // Grouping by item to compute proportional live weight for partial slaughters
      const catStats = slaughter.details.reduce((acc: any, d: any) => {
        const itemName = d.item.name;
        if (!acc[itemName]) acc[itemName] = { itemId: d.itemId, medias: 0, weight: 0 };
        acc[itemName].medias += 1;
        acc[itemName].weight += d.weight;
        return acc;
      }, {});

      let estimatedTotalLiveWeight = 0;
      const catBody = Object.keys(catStats).map((itemName) => {
        const itemId = catStats[itemName].itemId;
        const boughtForCat = batch.details.filter((bd: any) => bd.item.name === itemName);
        const bHeads = boughtForCat.reduce((acc: number, bd: any) => acc + bd.quantity, 0);
        const bWeight = hasClosurePrices
          ? batch.closure.prices
              .filter((p: any) => (p.item?.name ? p.item.name === itemName : p.itemId === itemId))
              .reduce((acc: number, p: any) => acc + p.liquidWeight, 0)
          : boughtForCat.reduce((acc: number, bd: any) => acc + bd.netWeight, 0);
        const headsEq = catStats[itemName].medias * 0.5;

        const proportionalLiveWeight =
          isMulti && bHeads > 0 ? (bWeight / bHeads) * headsEq : bWeight;
        estimatedTotalLiveWeight += proportionalLiveWeight;

        const yieldP =
          proportionalLiveWeight > 0
            ? (catStats[itemName].weight / proportionalLiveWeight) * 100
            : 0;

        return [
          itemName,
          `${catStats[itemName].medias}`,
          `${headsEq}`,
          `${catStats[itemName].weight.toLocaleString()} KG`,
          `${Math.round(proportionalLiveWeight).toLocaleString()} KG`,
          `${yieldP.toFixed(2)} %`,
        ];
      });

      const baseLiveForGlobal = isMulti ? estimatedTotalLiveWeight : totalBoughtWeight;
      const globalYield =
        baseLiveForGlobal > 0 ? (totalFaenaWeight / baseLiveForGlobal) * 100 : 0;

      doc.setFontSize(12);
      doc.setFont("helvetica", "bold");
      doc.text("Resumen de Rendimiento (Pie vs Gancho)", 14, 80);

      const resumenBody = [
        [
          "Cabezas (Lote Comprado vs Esta Faena)",
          `${totalBoughtHeads}`,
          `${totalFaenaHeads}`,
        ],
        [
          isMulti ? "Kilos Vivo Est. (Proporcional) vs Gancho" : "Kilos Netos (Compra vs Faena)",
          `${Math.round(baseLiveForGlobal).toLocaleString()} KG`,
          `${totalFaenaWeight.toLocaleString()} KG`,
        ],
        ["Rendimiento (%)", "-", `${globalYield.toFixed(2)} %`],
      ];

      autoTable(doc, {
        startY: 85,
        head: [["Concepto", "Compra (En Pie)", "Faena (Al Gancho)"]],
        body: resumenBody,
        theme: "grid",
        headStyles: { fillColor: mainColor },
        styles: { fontSize: 10 },
      });

      const finalY = (doc as any).lastAutoTable.finalY + 15;

      doc.setFontSize(12);
      doc.setFont("helvetica", "bold");
      doc.text("Detalle por Categoría", 14, finalY);

      autoTable(doc, {
        startY: finalY + 5,
        head: [
          [
            "Categoría",
            "Medias Reses",
            "Cabezas Eq.",
            "KG Gancho",
            isMulti ? "KG Pie Est." : "KG Pie",
            "Rend. %",
          ],
        ],
        body: catBody,
        theme: "grid",
        headStyles: { fillColor: [50, 50, 50] },
        styles: { fontSize: 9 },
      });

      const fileSuffix = isMulti ? `_Faena_${sequenceIndex}` : "";
      doc.save(
        `Liquidacion_Faena_Lote_${batch.batchNumber.toString().padStart(4, "0")}${fileSuffix}.pdf`
      );
    } catch (error) {
      console.error("Error generating PDF:", error);
      alert("Error al generar el PDF. Revisa la consola para más detalles.");
    }
  };

  return (
    <button
      onClick={handleDownload}
      className="flex items-center gap-2 px-4 py-2 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20 rounded-lg transition-colors font-medium text-sm"
    >
      <Download className="w-4 h-4" />
      PDF Rendimiento
    </button>
  );
}
