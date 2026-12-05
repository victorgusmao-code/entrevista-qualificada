import "server-only";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { formatarDataHora } from "@/lib/formatacao/datas";

// Sem hifenização automática (o padrão é a do inglês e quebra palavras em português)
Font.registerHyphenationCallback((palavra) => [palavra]);

const estilos = StyleSheet.create({
  pagina: { padding: 48, fontSize: 11, fontFamily: "Helvetica", lineHeight: 1.5 },
  titulo: { fontSize: 13, fontFamily: "Helvetica-Bold", marginBottom: 12, textAlign: "center" },
  paragrafo: { marginBottom: 8, textAlign: "justify" },
  rodape: { position: "absolute", bottom: 28, left: 48, right: 48, fontSize: 8, color: "#555" },
  assinatura: { marginTop: 36, borderTopWidth: 1, borderTopColor: "#000", width: 260, paddingTop: 4 },
});

/** PDF do Termo de CPT. A primeira linha do texto vira o título. */
export async function gerarPdfTermo(texto: string, opcoes: { nome: string; versaoDeclaracao: number; geradoEm: Date }) {
  const rodapeData = formatarDataHora(opcoes.geradoEm);
  const [primeira, ...resto] = texto.split("\n");
  const paragrafos = resto.join("\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const doc = (
    <Document title="Termo de Cobertura Parcial Temporária" language="pt-BR">
      <Page size="A4" style={estilos.pagina}>
        <Text style={estilos.titulo}>{primeira.trim()}</Text>
        {paragrafos.map((p, i) => (
          <Text key={i} style={estilos.paragrafo}>{p}</Text>
        ))}
        <View style={estilos.assinatura}>
          <Text>{opcoes.nome}</Text>
          <Text>Assinatura eletrônica do beneficiário</Text>
        </View>
        <Text style={estilos.rodape} fixed>
          Declaração de saúde versão {opcoes.versaoDeclaracao} · gerado em {rodapeData}
        </Text>
      </Page>
    </Document>
  );
  return renderToBuffer(doc);
}
