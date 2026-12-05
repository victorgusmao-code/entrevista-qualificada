import { NextResponse } from "next/server";

// Planilha modelo (layout provisório). Colunas decl_<id> trazem as respostas da declaração.
export async function GET() {
  const linhas = [
    "numero_proposta;operadora;vigencia;tipo;nome;cpf;data_nascimento;email;telefone;vendedor;corretora;decl_p1;decl_p2",
    "PLN-000100;Operadora Exemplo;01/02/2027;Titular;Nome do Titular;000.000.000-00;31/12/1980;titular@email.com;(11) 99999-0000;Vendedor;Corretora;Não;Não",
    "PLN-000100;Operadora Exemplo;01/02/2027;Dependente;Nome do Dependente;000.000.000-00;31/12/2010;;;Vendedor;Corretora;Não;Não",
  ];
  return new NextResponse("﻿" + linhas.join("\r\n") + "\r\n", {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="modelo-importacao.csv"',
    },
  });
}
