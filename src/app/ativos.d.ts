// Arquivos que o Vite entrega como endereço (o modelo de contrato é baixado só quando alguém gera um contrato).
declare module '*.docx?url' {
  const url: string;
  export default url;
}
