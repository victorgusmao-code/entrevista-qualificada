import { Suspense } from "react";
import type { Metadata } from "next";
import { criarClienteAdmin } from "@/lib/supabase/admin";
import { abrirEnvio } from "@/lib/assinatura/publico";
import { declaracaoPorId } from "@/lib/assinatura/dados";
import { formatarCid, montarTextoTermo } from "@/lib/termo/montar";
import { formatarDataHora } from "@/lib/formatacao/datas";
import { Assinatura } from "./assinatura";

export const metadata: Metadata = { title: "Assinatura de documentos", robots: { index: false, follow: false }, referrer: "no-referrer" };

function Indisponivel() {
  return (
    <div className="mx-auto flex max-w-lg flex-col gap-2 rounded-lg border bg-background p-6 text-center">
      <h1 className="text-lg font-semibold">Link indisponível</h1>
      <p className="text-sm text-muted-foreground">Este link não está disponível. Se precisar, fale com a equipe que enviou os documentos.</p>
    </div>
  );
}

async function Conteudo({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const envio = await abrirEnvio(token);
  if (!envio) return <Indisponivel />;

  const admin = criarClienteAdmin();
  const decl = await declaracaoPorId(admin, envio.declaracao_id);
  if (!decl) return <Indisponivel />;
  let termo: string | null = null;
  if (envio.termo_cpt_id) {
    const { data: t } = await admin.from("termo_cpt").select("modelo:modelo_id(texto)").eq("id", envio.termo_cpt_id).single<{ modelo: { texto: string } }>();
    if (t) termo = montarTextoTermo(t.modelo.texto, decl.dados);
  }
  // Somente o necessário para o beneficiário ler: versão final, sem comparativo e sem status (RN10)
  return (
    <Assinatura
      token={token}
      nome={envio.nome}
      expiraEm={formatarDataHora(envio.expira_em)}
      codigoConfirmado={envio.codigo_confirmado}
      codigoEnviado={envio.codigo_enviado}
      documentos={envio.documentos.map((d, i) => ({ nome: d.nome, href: `/assinar/${token}/documento/${i}` }))}
      perguntas={decl.dados.perguntas.map((p) => ({
        texto: p.texto,
        resposta: !decl.dados.respostas[p.id]
          ? "—"
          : p.tipo === "sim_nao"
            ? decl.dados.respostas[p.id] === "sim" ? "Sim" : "Não"
            : decl.dados.respostas[p.id],
      }))}
      dlps={decl.dados.dlps.map((d) => d.descricao + (d.cid10 ? ` (CID-10 ${formatarCid(d.cid10)})` : ""))}
      termo={termo}
    />
  );
}

export default function PaginaAssinatura({ params }: PageProps<"/assinar/[token]">) {
  return (
    <main className="flex flex-1 justify-center bg-muted px-3 py-6 sm:p-8">
      <div className="w-full max-w-2xl">
        <Suspense fallback={<p className="text-center text-sm text-muted-foreground">Carregando...</p>}>
          <Conteudo params={params} />
        </Suspense>
      </div>
    </main>
  );
}
