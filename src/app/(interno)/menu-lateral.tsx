"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function MenuLateral({ itens }: { itens: { href: string; rotulo: string }[] }) {
  const caminho = usePathname();
  return (
    <nav className="flex flex-col gap-1 p-3">
      {itens.map((item) => {
        const ativo = caminho === item.href || caminho.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "rounded-md px-3 py-2 text-sm hover:bg-muted",
              ativo && "bg-primary/10 font-medium text-primary",
            )}
          >
            {item.rotulo}
          </Link>
        );
      })}
    </nav>
  );
}
