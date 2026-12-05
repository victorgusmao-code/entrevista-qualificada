import { NextResponse, type NextRequest } from "next/server";
import { obterUsuarioAtual } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { parametroNumero } from "@/lib/dados/parametros";
import { consultaComercial, lerFiltrosComercial, paraCsv, rotuloConclusao, type LinhaComercial } from "@/lib/dados/comercial";
import { formatarData, formatarDataHora, hojeSaoPaulo } from "@/lib/formatacao/datas";

const LIMITE = 20000;

// Exportação do painel comercial: só as colunas da view, sem dados de saúde.
export async function GET(request: NextRequest) {
  const usuario = await obterUsuarioAtual();
  if (!usuario || !["comercial", "gestao"].includes(usuario.perfil)) return new NextResponse("Sem acesso", { status: 403 });
  const supabase = await criarClienteServidor();
  const filtros = lerFiltrosComercial(Object.fromEntries(request.nextUrl.searchParams));
  const diasParado = await parametroNumero(supabase, "dias_pendencia_parada", 5);
  const linhas: LinhaComercial[] = [];
  for (let de = 0; de < LIMITE; de += 1000) {
    const { data, error } = await consultaComercial(supabase, filtros, diasParado, false).range(de, de + 999);
    if (error) return new NextResponse("Falha na exportação", { status: 500 });
    linhas.push(...((data ?? []) as LinhaComercial[]));
    if (!data || data.length < 1000) break;
  }
  const csv = paraCsv([
    ["Proposta", "Operadora", "Vigência", "Vendedor", "Corretora", "Beneficiário", "Tipo", "CPF", "Status", "Conclusão", "No status desde", "Dias parado", "Agendamento", "Motivo da pendência", "Entrevistador"],
    ...linhas.map((l) => [
      l.numero_planium,
      l.operadora,
      formatarData(l.vigencia),
      l.vendedor ?? "",
      l.corretora ?? "",
      l.nome,
      l.tipo === "titular" ? "Titular" : "Dependente",
      l.cpf_mascarado,
      l.status,
      rotuloConclusao(l),
      formatarDataHora(l.status_desde),
      l.status_final ? "" : String(l.dias_no_status),
      formatarDataHora(l.data_agendamento),
      l.motivo_pendencia ?? "",
      l.entrevistador ?? "",
    ]),
  ]);
  await supabase.rpc("registrar_auditoria", {
    p_acao: "exportar",
    p_entidade: "painel_comercial",
    p_detalhes: { filtros, linhas: linhas.length },
    p_ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
  });
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="andamento-${hojeSaoPaulo()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
