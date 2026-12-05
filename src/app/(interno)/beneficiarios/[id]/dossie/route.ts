import { NextResponse, type NextRequest } from "next/server";
import { criarClienteServidor } from "@/lib/supabase/server";
import { obterUsuarioAtual } from "@/lib/auth/sessao";
import { gerarDossie, type DadosDossie } from "@/lib/assinatura/dossie";

const nome = (v: unknown) => (v as { nome?: string } | null)?.nome ?? null;

// Dossiê final em PDF (Entrevistador e Gestão), com registro em auditoria.
export async function GET(request: NextRequest, ctx: RouteContext<"/beneficiarios/[id]/dossie">) {
  const { id } = await ctx.params;
  const usuario = await obterUsuarioAtual();
  if (!usuario || !["entrevistador", "gestao"].includes(usuario.perfil)) return new NextResponse("Não encontrado", { status: 404 });
  const supabase = await criarClienteServidor();

  const [{ data: b }, { data: entrevistas }, { data: decls }, { data: historico }, { data: assinatura }] = await Promise.all([
    supabase
      .from("beneficiario")
      .select("nome, cpf, tipo, data_nascimento, email, status:status_id(nome), proposta:proposta_id(numero_planium, vigencia, operadora:operadora_id(nome))")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("entrevista").select("data_agendada, inicio, fim, canal, cancelada, gravacao_path, detalhamento, entrevistador:entrevistador_id(nome)").eq("beneficiario_id", id).order("data_agendada"),
    supabase
      .from("declaracao")
      .select("id, numero_versao, respostas, criado_em, anexo_path, modelo:modelo_id(perguntas), dlp(descricao, cid10, confirmada), alteracao_declaracao(data_hora, pergunta, valor_anterior, valor_novo, motivo, minuto_gravacao, autor:autor_id(nome))")
      .eq("beneficiario_id", id)
      .order("numero_versao"),
    supabase.from("historico_status").select("data_hora, justificativa, anterior:status_anterior_id(nome), novo:status_novo_id(nome), autor:autor_id(nome)").eq("beneficiario_id", id).order("data_hora"),
    supabase.from("assinatura").select("data_hora, email_usado, hash, ip, pdf_assinado_path").eq("beneficiario_id", id).eq("status", "assinada").maybeSingle(),
  ]);
  if (!b || !decls || decls.length === 0) return new NextResponse("Não encontrado", { status: 404 });

  const anexos: DadosDossie["anexos"] = [];
  const original = decls[0];
  if (original.anexo_path) {
    const { data } = await supabase.storage.from("documentos").download(original.anexo_path);
    if (data) anexos.push({ nome: "Declaração original (anexo)", bytes: new Uint8Array(await data.arrayBuffer()) });
  }
  if (assinatura?.pdf_assinado_path) {
    const { data } = await supabase.storage.from("documentos").download(assinatura.pdf_assinado_path);
    if (data) anexos.push({ nome: "Documentos assinados", bytes: new Uint8Array(await data.arrayBuffer()) });
  }

  const proposta = b.proposta as unknown as { numero_planium: string; vigencia: string; operadora: { nome: string } };
  const ultima = decls[decls.length - 1];
  const pdf = await gerarDossie({
    geradoPor: usuario.nome,
    beneficiario: { nome: b.nome, cpf: b.cpf, tipo: b.tipo, data_nascimento: b.data_nascimento, email: b.email, status: nome(b.status) ?? "" },
    proposta: { numero: proposta.numero_planium, operadora: proposta.operadora.nome, vigencia: proposta.vigencia },
    entrevistas: (entrevistas ?? []).map((e) => ({
      data_agendada: e.data_agendada,
      inicio: e.inicio,
      fim: e.fim,
      canal: e.canal,
      cancelada: e.cancelada,
      entrevistador: nome(e.entrevistador) ?? "",
      gravacao: e.gravacao_path,
      detalhamento: e.detalhamento,
    })),
    perguntas: ((ultima.modelo as unknown as { perguntas: DadosDossie["perguntas"] }) ?? { perguntas: [] }).perguntas,
    versoes: decls.map((d) => ({ numero: d.numero_versao, respostas: d.respostas ?? {}, criado_em: d.criado_em, anexo: Boolean(d.anexo_path), dlps: d.dlp ?? [] })),
    alteracoes: decls.flatMap((d) =>
      (d.alteracao_declaracao ?? []).map((a) => ({
        versao: d.numero_versao,
        data_hora: a.data_hora,
        autor: nome(a.autor) ?? "",
        pergunta: a.pergunta,
        anterior: a.valor_anterior,
        novo: a.valor_novo,
        motivo: a.motivo,
        minuto: a.minuto_gravacao,
      })),
    ).sort((x, y) => x.data_hora.localeCompare(y.data_hora)),
    historico: (historico ?? []).map((h) => ({ data_hora: h.data_hora, de: nome(h.anterior), para: nome(h.novo) ?? "", autor: nome(h.autor), justificativa: h.justificativa })),
    assinatura: assinatura ? { data_hora: assinatura.data_hora!, email: assinatura.email_usado, hash: assinatura.hash!, ip: assinatura.ip as string | null } : null,
    anexos,
  });
  await supabase.rpc("registrar_auditoria", {
    p_acao: "download",
    p_entidade: "dossie",
    p_registro_id: id,
    p_ip: request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null,
  });
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="dossie-${proposta.numero_planium}.pdf"`, "Cache-Control": "no-store" },
  });
}
