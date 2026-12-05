"use client";

import { startTransition, useActionState, useState } from "react";
import Link from "next/link";
import { processarImportacao, type EstadoImportacao } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatarCpf } from "@/lib/regras/cpf";

export function FormularioImportacao() {
  const [estado, acao, pendente] = useActionState<EstadoImportacao, FormData>(processarImportacao, { etapa: "inicial" });
  const [soErros, setSoErros] = useState(false);
  // O arquivo fica no estado: o React limpa o formulário depois de cada envio
  const [arquivo, setArquivo] = useState<File | null>(null);

  const enviar = (confirma: boolean, escolhido: File | null = arquivo) => {
    if (!escolhido) return;
    const fd = new FormData();
    fd.set("arquivo", escolhido);
    fd.set("confirmar", confirma ? "1" : "0");
    startTransition(() => acao(fd));
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-2">
          <label htmlFor="arquivo" className="text-sm font-medium">
            Planilha (.xlsx ou .csv, até 5 MB)
          </label>
          <Input
            id="arquivo"
            type="file"
            accept=".xlsx,.csv"
            className="w-96"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setArquivo(f);
              enviar(false, f);
            }}
          />
        </div>
        <Button type="button" variant="outline" disabled={pendente || !arquivo} onClick={() => enviar(false)}>
          {pendente ? "Processando..." : "Pré-visualizar"}
        </Button>
        <a href="/importacao/modelo" className="text-sm text-primary hover:underline">
          Baixar planilha modelo
        </a>
      </div>

      {estado.etapa === "erro" && <Alert variant="destructive">{estado.mensagem}</Alert>}

      {estado.etapa === "concluida" && (
        <Alert>
          <p className="font-medium">Importação de {estado.arquivo} concluída.</p>
          <p>
            {estado.beneficiariosNovos} beneficiário(s) cadastrado(s) em {estado.propostasNovas} proposta(s) nova(s)
            {estado.propostasExistentes ? ` e ${estado.propostasExistentes} já existente(s)` : ""}.
            {estado.ignorados ? ` ${estado.ignorados} já estava(m) cadastrado(s) e foi(ram) ignorado(s).` : ""}
            {estado.linhasComErro ? ` ${estado.linhasComErro} linha(s) com erro não foram importadas.` : ""}
          </p>
          <Link href="/fila" className="text-primary hover:underline">
            Ver na fila
          </Link>
        </Alert>
      )}

      {estado.etapa === "previa" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="font-medium">{estado.arquivo}:</span>
            <Badge variant="secondary">{estado.resumo.total} linhas</Badge>
            <Badge variant="sucesso">{estado.resumo.validas} válidas</Badge>
            {estado.resumo.comErro > 0 && <Badge variant="perigo">{estado.resumo.comErro} com erro</Badge>}
            {estado.resumo.jaCadastradas > 0 && <Badge variant="alerta">{estado.resumo.jaCadastradas} já cadastradas</Badge>}
            {estado.colunasDeclaracao.length > 0 && (
              <span className="text-muted-foreground">Respostas da declaração: {estado.colunasDeclaracao.join(", ")}</span>
            )}
            <label className="ml-auto flex items-center gap-2">
              <input type="checkbox" checked={soErros} onChange={(e) => setSoErros(e.target.checked)} />
              Mostrar só linhas com erro
            </label>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Linha</TableHead>
                <TableHead>Proposta</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Nome</TableHead>
                <TableHead>CPF</TableHead>
                <TableHead>Situação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {estado.linhas
                .filter((l) => !soErros || l.erros.length)
                .slice(0, 1000)
                .map((l) => (
                  <TableRow key={l.numero} className={l.erros.length ? "bg-red-50" : undefined}>
                    <TableCell>{l.numero}</TableCell>
                    <TableCell>{l.numero_proposta}</TableCell>
                    <TableCell>{l.tipo}</TableCell>
                    <TableCell>{l.nome}</TableCell>
                    <TableCell className="whitespace-nowrap">{l.cpf.length === 11 ? formatarCpf(l.cpf) : l.cpf}</TableCell>
                    <TableCell>
                      {l.erros.length ? (
                        <ul className="list-disc pl-4 text-red-800">
                          {l.erros.map((e) => (
                            <li key={e}>{e}</li>
                          ))}
                        </ul>
                      ) : l.avisos.length ? (
                        <span className="text-amber-800">{l.avisos.join("; ")}</span>
                      ) : (
                        <span className="text-emerald-700">OK</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
          <div className="flex items-center gap-3">
            <Button type="button" disabled={pendente || estado.resumo.validas === 0} onClick={() => enviar(true)}>
              {pendente ? "Importando..." : `Importar ${estado.resumo.validas} linha(s) válida(s)`}
            </Button>
            {estado.resumo.comErro > 0 && (
              <span className="text-sm text-muted-foreground">Linhas com erro ficam de fora. Corrija e importe de novo depois.</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
