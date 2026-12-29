"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { cancelEmptyFaena } from "@/actions/faena";
import { useRouter } from "next/navigation";

export function CancelFaenaButton({ slaughterId }: { slaughterId: string }) {
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function handleCancel() {
    if (!confirm("¿Cancelar esta faena vacía? El lote volverá a estar disponible para faena.")) {
      return;
    }
    setLoading(true);
    const res = await cancelEmptyFaena(slaughterId);
    if (res.success) {
      router.push("/operaciones/faena");
      router.refresh();
    } else {
      alert("Error: " + res.error);
      setLoading(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleCancel}
      disabled={loading}
      className="flex items-center gap-2 px-3 py-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/20 rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
    >
      <Trash2 className="w-4 h-4" />
      {loading ? "Cancelando..." : "Cancelar Faena"}
    </button>
  );
}
