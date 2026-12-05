import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { criarClienteAdmin } from "@/lib/supabase/admin";

type Item = { bucket: string; caminho: string; beneficiario_id: string; motivo: string };

function autorizado(request: NextRequest) {
  const segredo = process.env.CRON_SECRET;
  if (!segredo || segredo.length < 32) return false;
  const recebido = Buffer.from(request.headers.get("authorization") ?? "");
  const esperado = Buffer.from(`Bearer ${segredo}`);
  return recebido.length === esperado.length && timingSafeEqual(recebido, esperado);
}

/**
 * Rotina de retenção (agendada pelo Vercel Cron, ver vercel.json): apaga do Storage as gravações e
 * documentos cujo prazo (parâmetros retencao_*_meses) venceu e registra cada arquivo em descarte_registro.
 * Prazo "null" = não descarta. Protegida por CRON_SECRET no cabeçalho Authorization.
 */
async function executar(request: NextRequest) {
  if (!autorizado(request)) return NextResponse.json({ erro: "Não autorizado" }, { status: 401 });

  const admin = criarClienteAdmin();
  let total = 0;
  const falhas: string[] = [];

  for (let lote = 0; lote < 20; lote++) {
    const { data, error } = await admin.rpc("retencao_pendentes", { p_limite: 200 });
    if (error) return NextResponse.json({ erro: "Falha ao listar pendências", descartados: total }, { status: 500 });
    const itens = ((data ?? []) as Item[]).filter((i) => !falhas.includes(`${i.bucket}/${i.caminho}`));
    if (itens.length === 0) break;

    const removidos: Item[] = [];
    for (const bucket of new Set(itens.map((i) => i.bucket))) {
      const doBucket = itens.filter((i) => i.bucket === bucket);
      const { error: erroRemocao } = await admin.storage.from(bucket).remove(doBucket.map((i) => i.caminho));
      if (erroRemocao) falhas.push(...doBucket.map((i) => `${i.bucket}/${i.caminho}`));
      else removidos.push(...doBucket);
    }
    if (removidos.length > 0) {
      const { data: qtd, error: erroRegistro } = await admin.rpc("retencao_registrar", { p_itens: removidos });
      if (erroRegistro) return NextResponse.json({ erro: "Falha ao registrar descarte", descartados: total }, { status: 500 });
      total += Number(qtd ?? 0);
    }
    if (removidos.length === 0) break;
  }

  return NextResponse.json({ descartados: total, falhas: falhas.length });
}

export const GET = executar;
export const POST = executar;
