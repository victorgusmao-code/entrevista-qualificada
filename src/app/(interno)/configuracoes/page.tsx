import Link from "next/link";
import { exigirPerfil } from "@/lib/auth/sessao";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const SECOES = [
  { href: "/configuracoes/operadoras", titulo: "Operadoras, modelos e roteiros", texto: "Cadastro de operadoras e, para cada uma, o modelo de declaração, o modelo do Termo de CPT e o roteiro da entrevista, com versões." },
  { href: "/configuracoes/status", titulo: "Status e transições", texto: "Nomes, ordem, o que o comercial vê e quais mudanças de status são permitidas." },
  { href: "/configuracoes/motivos", titulo: "Motivos de dispensa", texto: "Lista de motivos usados para dispensar a entrevista." },
  { href: "/configuracoes/triagem", titulo: "Regras de triagem", texto: "Quando o sistema sugere entrevista: respostas, IMC e idade." },
  { href: "/configuracoes/parametros", titulo: "Parâmetros", texto: "Prazos e limites: pendência parada, validade do link, sessão, bloqueio, retenção." },
];

export default async function PaginaConfiguracoes() {
  await exigirPerfil("gestao");
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">Configurações</h1>
        <p className="text-muted-foreground">Toda alteração fica registrada no log de auditoria.</p>
      </div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {SECOES.map((s) => (
          <Link key={s.href} href={s.href} className="rounded-xl transition-shadow hover:shadow-md">
            <Card className="h-full">
              <CardHeader><CardTitle>{s.titulo}</CardTitle></CardHeader>
              <CardContent className="text-sm text-muted-foreground">{s.texto}</CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
