import "server-only";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { PDFDocument } from "pdf-lib";
import { formatarData, formatarDataHora } from "@/lib/formatacao/datas";
import { formatarCpf } from "@/lib/regras/cpf";
import { formatarCid } from "@/lib/termo/montar";

Font.registerHyphenationCallback((palavra) => [palavra]);

const s = StyleSheet.create({
  pagina: { padding: 44, fontSize: 9.5, fontFamily: "Helvetica", lineHeight: 1.4 },
  titulo: { fontSize: 15, fontFamily: "Helvetica-Bold", marginBottom: 4 },
  secao: { fontSize: 11.5, fontFamily: "Helvetica-Bold", marginTop: 14, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: "#999", paddingBottom: 2 },
  linha: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#ddd", paddingVertical: 2.5 },
  rotulo: { width: 150, color: "#444" },
  flex: { flex: 1 },
  col: { width: 90 },
  negrito: { fontFamily: "Helvetica-Bold" },
  cinza: { color: "#555" },
  rodape: { position: "absolute", bottom: 24, left: 44, right: 44, fontSize: 7.5, color: "#666" },
});

type Pergunta = { id: string; texto: string; tipo: string };

export type DadosDossie = {
  geradoPor: string;
  beneficiario: { nome: string; cpf: string; tipo: string; data_nascimento: string; email: string | null; status: string };
  proposta: { numero: string; operadora: string; vigencia: string };
  entrevistas: { data_agendada: string; inicio: string | null; fim: string | null; canal: string; cancelada: boolean; entrevistador: string; gravacao: string | null; detalhamento: string | null }[];
  perguntas: Pergunta[];
  versoes: { numero: number; respostas: Record<string, string>; criado_em: string; anexo: boolean; dlps: { descricao: string; cid10: string | null; confirmada: boolean }[] }[];
  alteracoes: { versao: number; data_hora: string; autor: string; pergunta: string; anterior: string | null; novo: string | null; motivo: string; minuto: string | null }[];
  historico: { data_hora: string; de: string | null; para: string; autor: string | null; justificativa: string | null }[];
  assinatura: { data_hora: string; email: string; hash: string; ip: string | null } | null;
  anexos: { nome: string; bytes: Uint8Array }[];
};

const resp = (p: Pergunta | undefined, v: string | null | undefined) =>
  !v ? "—" : p?.tipo === "sim_nao" ? (v === "sim" ? "Sim" : v === "nao" ? "Não" : v) : v;

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <View style={s.linha}>
      <Text style={s.rotulo}>{rotulo}</Text>
      <Text style={s.flex}>{valor || "—"}</Text>
    </View>
  );
}

/** Dossiê: resumo (cadastro, entrevista, declaração original, retificação e histórico) + anexos (original em PDF e documentos assinados). */
export async function gerarDossie(d: DadosDossie) {
  const original = d.versoes[0];
  const final = d.versoes[d.versoes.length - 1];
  const porId = new Map(d.perguntas.map((p) => [p.id, p]));
  const resumo = await renderToBuffer(
    <Document title={`Dossiê · ${d.beneficiario.nome}`} language="pt-BR">
      <Page size="A4" style={s.pagina}>
        <Text style={s.titulo}>Dossiê da entrevista qualificada</Text>
        <Text style={s.cinza}>Gerado em {formatarDataHora(new Date())} por {d.geradoPor}. Documento interno e confidencial (dados de saúde).</Text>

        <Text style={s.secao}>Beneficiário e proposta</Text>
        <Linha rotulo="Nome" valor={d.beneficiario.nome} />
        <Linha rotulo="CPF" valor={formatarCpf(d.beneficiario.cpf)} />
        <Linha rotulo="Tipo" valor={d.beneficiario.tipo === "titular" ? "Titular" : "Dependente"} />
        <Linha rotulo="Data de nascimento" valor={formatarData(d.beneficiario.data_nascimento)} />
        <Linha rotulo="E-mail" valor={d.beneficiario.email ?? ""} />
        <Linha rotulo="Proposta" valor={`${d.proposta.numero} · ${d.proposta.operadora} · vigência ${formatarData(d.proposta.vigencia)}`} />
        <Linha rotulo="Status atual" valor={d.beneficiario.status} />

        <Text style={s.secao}>Registro da entrevista</Text>
        {d.entrevistas.length === 0 ? <Text>Nenhuma entrevista.</Text> : null}
        {d.entrevistas.map((e, i) => (
          <View key={i} style={{ marginBottom: 6 }} wrap={false}>
            <Text style={s.negrito}>
              {formatarDataHora(e.data_agendada)} · {e.canal === "video" ? "Vídeo" : "Ligação"} · {e.entrevistador}
              {e.cancelada ? " · cancelada" : e.fim ? " · realizada" : " · agendada"}
            </Text>
            {e.inicio ? <Text>Início {formatarDataHora(e.inicio)}{e.fim ? ` · fim ${formatarDataHora(e.fim)}` : ""}</Text> : null}
            {e.gravacao ? <Text>Gravação: {e.gravacao.split("/").pop()}</Text> : null}
            {e.detalhamento ? <Text>Detalhamento: {e.detalhamento}</Text> : null}
          </View>
        ))}

        <Text style={s.secao}>Declaração original × versão final ({final.numero})</Text>
        {original.anexo ? <Text style={{ marginBottom: 4 }}>A declaração original foi anexada em PDF e está ao final deste dossiê.</Text> : null}
        <View style={[s.linha, s.negrito]}>
          <Text style={s.flex}>Pergunta</Text>
          <Text style={s.col}>Original</Text>
          <Text style={s.col}>Versão {final.numero}</Text>
        </View>
        {d.perguntas.map((p, i) => (
          <View key={p.id} style={s.linha} wrap={false}>
            <Text style={s.flex}>{i + 1}. {p.texto}</Text>
            <Text style={s.col}>{resp(p, original.respostas[p.id])}</Text>
            <Text style={[s.col, original.respostas[p.id] !== final.respostas[p.id] ? s.negrito : {}]}>{resp(p, final.respostas[p.id])}</Text>
          </View>
        ))}
        <View style={s.linha}>
          <Text style={s.flex}>DLP</Text>
          <Text style={s.col}>{original.dlps.map((x) => x.descricao).join("; ") || "—"}</Text>
          <Text style={s.col}>{final.dlps.map((x) => `${x.descricao}${x.cid10 ? ` (${formatarCid(x.cid10)})` : ""}`).join("; ") || "—"}</Text>
        </View>

        <Text style={s.secao}>Histórico de alterações da declaração</Text>
        {d.alteracoes.length === 0 ? <Text>Nenhuma alteração.</Text> : null}
        {d.alteracoes.map((a, i) => {
          const [pid, ...resto] = a.pergunta.split(" · ");
          const p = porId.get(pid);
          return (
            <View key={i} style={{ marginBottom: 5 }} wrap={false}>
              <Text style={s.cinza}>
                {formatarDataHora(a.data_hora)} · versão {a.versao} · {a.autor}{a.minuto ? ` · minuto ${a.minuto} da gravação` : ""}
              </Text>
              <Text>
                {p ? p.texto : resto.join(" · ") || a.pergunta}: {resp(p, a.anterior)} → {resp(p, a.novo)}
              </Text>
              <Text>Motivo: {a.motivo}</Text>
            </View>
          );
        })}

        <Text style={s.secao}>Histórico de status</Text>
        {d.historico.map((h, i) => (
          <Text key={i}>
            {formatarDataHora(h.data_hora)} · {h.de ? `${h.de} → ` : ""}{h.para} · {h.autor ?? "Sistema"}{h.justificativa ? ` · "${h.justificativa}"` : ""}
          </Text>
        ))}

        <Text style={s.secao}>Assinatura</Text>
        {d.assinatura ? (
          <>
            <Linha rotulo="Assinado em" valor={formatarDataHora(d.assinatura.data_hora)} />
            <Linha rotulo="E-mail do link" valor={d.assinatura.email} />
            <Linha rotulo="IP" valor={d.assinatura.ip ?? ""} />
            <Linha rotulo="SHA-256 do PDF assinado" valor={d.assinatura.hash} />
            <Text style={{ marginTop: 4 }}>Os documentos assinados, com a página de evidências, estão ao final deste dossiê.</Text>
          </>
        ) : (
          <Text>Ainda não assinado.</Text>
        )}
        <Text style={s.rodape} fixed>{`Dossiê · ${d.beneficiario.nome} · proposta ${d.proposta.numero}`}</Text>
      </Page>
    </Document>,
  );

  const final_ = await PDFDocument.load(resumo);
  for (const anexo of d.anexos) {
    const origem = await PDFDocument.load(anexo.bytes);
    const paginas = await final_.copyPages(origem, origem.getPageIndices());
    paginas.forEach((p) => final_.addPage(p));
  }
  final_.setTitle(`Dossiê · ${d.beneficiario.nome}`);
  return final_.save();
}
