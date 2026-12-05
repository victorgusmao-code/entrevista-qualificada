"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { exigirPerfil } from "@/lib/auth/sessao";
import { criarClienteServidor } from "@/lib/supabase/server";
import { montarTextoTermo } from "@/lib/termo/montar";
import { gerarPdfTermo } from "@/lib/termo/pdf";
import { adapters } from "@/lib/adapters";
import { declaracaoAtual } from "@/lib/assinatura/dados";
import { gerarPdfDeclaracao } from "@/lib/assinatura/pdf-declaracao";
import { gerarToken, hashToken } from "@/lib/assinatura/segredos";
import { formatarDataHora } from "@/lib/formatacao/datas";

export type EstadoAcao = { erro?: string; ok?: string };

const caminhos = (id: string) => [`/beneficiarios/${id}`, `/beneficiarios/${id}/entrevista`, "/fila", "/agenda"];
const revalidar = (id: string) => caminhos(id).forEach((c) => revalidatePath(c));

async function ipAtual() {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
}

export async function iniciarEntrevista(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const id = String(formData.get("beneficiario_id"));
  const entrevista = String(formData.get("entrevista_id"));
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("iniciar_entrevista", { p_entrevista: entrevista });
  if (error) return { erro: error.message };
  revalidar(id);
  return { ok: "Entrevista iniciada." };
}

export async function concluirEntrevista(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const id = String(formData.get("beneficiario_id"));
  const entrevista = String(formData.get("entrevista_id"));
  const gravacao = String(formData.get("gravacao") ?? "");
  const detalhamento = String(formData.get("detalhamento") ?? "").trim();
  if (!gravacao) return { erro: "Anexe a gravação da entrevista antes de concluir." };
  if (!detalhamento) return { erro: "Escreva o detalhamento da entrevista." };
  const supabase = await criarClienteServidor();
  const { error } = await supabase.rpc("concluir_entrevista", { p_entrevista: entrevista, p_gravacao: gravacao, p_detalhamento: detalhamento });
  if (error) return { erro: error.message };
  await supabase.rpc("registrar_auditoria", {
    p_acao: "upload",
    p_entidade: "entrevista",
    p_registro_id: entrevista,
    p_detalhes: { caminho: gravacao },
    p_ip: await ipAtual(),
  });
  revalidar(id);
  return { ok: "Entrevista concluída. O beneficiário está em retificação." };
}

type DlpEntrada = { descricao: string; cid10: string | null; confirmada: boolean };

export async function salvarRetificacao(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const id = String(formData.get("beneficiario_id"));
  const ids = String(formData.get("perguntas") ?? "").split(",").filter(Boolean);
  const respostas: Record<string, string> = {};
  const alteracoes: Record<string, { motivo: string; minuto: string }> = {};
  for (const p of ids) {
    respostas[p] = String(formData.get(`resp_${p}`) ?? "").trim();
    const motivo = String(formData.get(`motivo_${p}`) ?? "").trim();
    const minuto = String(formData.get(`minuto_${p}`) ?? "").trim();
    if (motivo || minuto) alteracoes[p] = { motivo, minuto };
    if (minuto && !/^\d{1,3}:[0-5]\d$/.test(minuto)) return { erro: "Minuto da gravação deve estar no formato mm:ss (ex.: 12:30)." };
  }
  let dlps: DlpEntrada[];
  try {
    dlps = JSON.parse(String(formData.get("dlps") ?? "[]"));
  } catch {
    return { erro: "Lista de DLP inválida." };
  }
  const semCid = dlps.find((d) => d.confirmada && !d.cid10);
  if (semCid) return { erro: `Escolha o CID-10 para confirmar a DLP "${semCid.descricao}".` };
  const minutoDlp = String(formData.get("minuto_dlp") ?? "").trim();
  if (minutoDlp && !/^\d{1,3}:[0-5]\d$/.test(minutoDlp)) return { erro: "Minuto da gravação deve estar no formato mm:ss (ex.: 12:30)." };

  const supabase = await criarClienteServidor();
  const { data, error } = await supabase.rpc("salvar_retificacao", {
    p_beneficiario: id,
    p_respostas: respostas,
    p_alteracoes: alteracoes,
    p_dlps: dlps,
    p_motivo_dlp: String(formData.get("motivo_dlp") ?? "").trim() || null,
    p_minuto_dlp: minutoDlp || null,
  });
  if (error) {
    if (error.message.includes("minuto_gravacao")) return { erro: "Minuto da gravação deve estar no formato mm:ss (ex.: 12:30)." };
    if (error.message.includes("cid10")) return { erro: "CID-10 não encontrado na tabela." };
    return { erro: error.message };
  }
  revalidar(id);
  const r = data as { numero_versao: number; link_cancelado: boolean };
  return {
    ok: `Retificação salva como versão ${r.numero_versao}.${r.link_cancelado ? " O link de assinatura enviado foi cancelado; envie de novo depois de revisar." : ""}`,
  };
}

export async function gerarTermoCpt(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const id = String(formData.get("beneficiario_id"));
  const supabase = await criarClienteServidor();

  const [{ data: b }, { data: decl }, { data: modeloId }] = await Promise.all([
    supabase
      .from("beneficiario")
      .select("nome, cpf, proposta:proposta_id(numero_planium, operadora:operadora_id(nome))")
      .eq("id", id)
      .single<{ nome: string; cpf: string; proposta: { numero_planium: string; operadora: { nome: string } } }>(),
    supabase
      .from("declaracao")
      .select("id, numero_versao, dlp(descricao, cid10, confirmada)")
      .eq("beneficiario_id", id)
      .order("numero_versao", { ascending: false })
      .limit(1)
      .maybeSingle<{ id: string; numero_versao: number; dlp: DlpEntrada[] }>(),
    supabase.rpc("modelo_termo_ativo", { p_beneficiario: id }),
  ]);
  if (!b || !decl) return { erro: "Beneficiário fora do seu escopo." };
  if (!modeloId) return { erro: "A operadora não tem modelo de Termo de CPT ativo." };
  const confirmadas = decl.dlp.filter((d) => d.confirmada);
  if (confirmadas.length === 0) return { erro: "O Termo de CPT exige ao menos uma DLP confirmada." };
  const { data: modelo } = await supabase.from("modelo_termo_cpt").select("texto").eq("id", modeloId).single();

  const texto = montarTextoTermo(modelo!.texto, {
    nome: b.nome,
    cpf: b.cpf,
    proposta: b.proposta.numero_planium,
    operadora: b.proposta.operadora.nome,
    dlps: confirmadas.sort((x, y) => x.descricao.localeCompare(y.descricao, "pt-BR")),
  });
  const pdf = await gerarPdfTermo(texto, { nome: b.nome, versaoDeclaracao: decl.numero_versao, geradoEm: new Date() });
  const caminho = `${id}/termo-cpt-v${decl.numero_versao}-${crypto.randomUUID()}.pdf`;
  const { error: erroUpload } = await supabase.storage.from("documentos").upload(caminho, pdf, { contentType: "application/pdf", upsert: false });
  if (erroUpload) return { erro: "Não foi possível salvar o PDF do termo." };
  const { error } = await supabase.rpc("registrar_termo_cpt", { p_declaracao: decl.id, p_modelo: modeloId, p_pdf: caminho });
  if (error) return { erro: error.message };
  revalidar(id);
  return { ok: `Termo de CPT gerado sobre a versão ${decl.numero_versao} da declaração.` };
}

export async function enviarParaAssinatura(_: EstadoAcao, formData: FormData): Promise<EstadoAcao> {
  await exigirPerfil("entrevistador", "gestao");
  const id = String(formData.get("beneficiario_id"));
  const email = String(formData.get("email") ?? "").trim();
  const observacao = String(formData.get("observacao_troca") ?? "").trim();
  if (!email) return { erro: "Informe o e-mail que vai receber o link." };
  const supabase = await criarClienteServidor();

  const atual = await declaracaoAtual(supabase, id);
  if (!atual) return { erro: "Beneficiário fora do seu escopo." };
  if (Object.keys(atual.dados.respostas).length === 0) {
    return { erro: "Registre as respostas da declaração na retificação antes de enviar." };
  }
  const { data: termo } = await supabase.from("termo_cpt").select("pdf_path").eq("declaracao_id", atual.declaracaoId).maybeSingle();

  const pdf = await gerarPdfDeclaracao(atual.dados);
  const caminho = `${id}/declaracao-v${atual.dados.versao}-${crypto.randomUUID()}.pdf`;
  const { error: erroUpload } = await supabase.storage.from("documentos").upload(caminho, pdf, { contentType: "application/pdf", upsert: false });
  if (erroUpload) return { erro: "Não foi possível salvar o PDF da declaração." };
  const documentos = [{ nome: `Declaração de saúde (versão ${atual.dados.versao})`, caminho }];
  if (termo?.pdf_path) documentos.push({ nome: "Termo de Cobertura Parcial Temporária (CPT)", caminho: termo.pdf_path });

  const token = gerarToken();
  const { data, error } = await supabase.rpc("enviar_para_assinatura", {
    p_beneficiario: id,
    p_declaracao: atual.declaracaoId,
    p_email: email,
    p_observacao_troca: observacao || null,
    p_token_hash: hashToken(token),
    p_documentos: documentos,
  });
  if (error) return { erro: error.message };
  const envio = data as { id: string; expira_em: string; troca_email: boolean };

  const base = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  await adapters.email.enviarAoBeneficiario({
    tipo: "link_assinatura",
    para: email.toLowerCase(),
    nome: atual.dados.nome,
    link: `${base}/assinar/${token}`,
    expiraEm: formatarDataHora(envio.expira_em),
  });
  await supabase.rpc("registrar_auditoria", {
    p_acao: "enviar_assinatura",
    p_entidade: "assinatura",
    p_registro_id: envio.id,
    p_detalhes: { troca_email: envio.troca_email },
    p_ip: await ipAtual(),
  });
  revalidar(id);
  return { ok: `Link de assinatura enviado para ${email.toLowerCase()}, válido até ${formatarDataHora(envio.expira_em)}.` };
}
