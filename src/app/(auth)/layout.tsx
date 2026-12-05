export default function LayoutAuth({ children }: LayoutProps<"/">) {
  return <main className="flex flex-1 items-center justify-center bg-muted p-4">{children}</main>;
}
