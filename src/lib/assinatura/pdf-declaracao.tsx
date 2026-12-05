import "server-only";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatarCpf } from "@/lib/regras/cpf";
import { formatarDataHora } from "@/lib/formatacao/datas";
import { formatarCid } from "@/lib/termo/montar";

Font.registerHyphenationCallback((palavra) => [palavra]);

const estilos = StyleSheet.create({
  pagina: { padding: 48, fontSize: 10, fontFamily: "Helvetica", lineHeight: 1.4 },
  titulo: { fontSize: 13, fontFamily: "Helvetica-Bold", marginBottom: 4, textAlign: "center" },
  sub: { textAlign: "center", marginBottom: 16, color: "#444" },
  item: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#ccc", paddingVertical: 4 },
  pergunta: { flex: 1, paddingRight: 8 },
  resposta: { width: 140, fontFamily: "Helvetica-Bold" },
  secao: { fontFamily: "Helvetica-Bold", marginTop: 16, marginBottom: 6 },
  rodape: { position: "absolute", bottom: 28, left: 48, right: 48, fontSize: 8, color: "#555" },
});

export type DadosDeclaracaoPdf = {
  nome: string;
  cpf: string;
  proposta: string;
  operadora: string;
  versao: number;
  perguntas: { id: string; texto: string; tipo: string }[];
  respostas: Record<string, string>;
  dlps: { descricao: string; cid10: string | null }[];
};

const resposta = (tipo: string, v: string | undefined) =>
  !v ? "—" : tipo === "sim_nao" ? (v === "sim" ? "Sim" : v === "nao" ? "Não" : v) : v;

/** Declaração de saúde para o beneficiário: só a versão final, sem comparativo (RN10). */
export async function gerarPdfDeclaracao(d: DadosDeclaracaoPdf, geradoEm = new Date()) {
  const rodape = `Declaração de saúde versão ${d.versao} · gerado em ${formatarDataHora(geradoEm)}`;
  return renderToBuffer(
    <Document title="Declaração de Saúde" language="pt-BR">
      <Page size="A4" style={estilos.pagina}>
        <Text style={estilos.titulo}>DECLARAÇÃO DE SAÚDE</Text>
        <Text style={estilos.sub}>
          {d.nome} · CPF {formatarCpf(d.cpf)} · Proposta {d.proposta} · {d.operadora}
        </Text>
        {d.perguntas.map((p, i) => (
          <View key={p.id} style={estilos.item} wrap={false}>
            <Text style={estilos.pergunta}>{i + 1}. {p.texto}</Text>
            <Text style={estilos.resposta}>{resposta(p.tipo, d.respostas[p.id])}</Text>
          </View>
        ))}
        <Text style={estilos.secao}>Doenças e lesões preexistentes declaradas</Text>
        {d.dlps.length === 0 ? (
          <Text>Nenhuma.</Text>
        ) : (
          d.dlps.map((x, i) => (
            <Text key={i}>
              {i + 1}. {x.descricao}{x.cid10 ? ` (CID-10 ${formatarCid(x.cid10)})` : ""}
            </Text>
          ))
        )}
        <Text style={{ marginTop: 16 }}>
          Declaro que as informações acima são verdadeiras e completas, conforme prestadas na entrevista qualificada.
        </Text>
        <Text style={estilos.rodape} fixed>{rodape}</Text>
      </Page>
    </Document>,
  );
}
