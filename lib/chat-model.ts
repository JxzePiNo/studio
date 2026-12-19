import OpenAI from "openai";

export function chatSettings(question: string, subject: string) {
  const advanced = question.length > 450 ||
    /dimostr|deriva(?:re|zione|mi)|passo (?:per|a) passo|approfond|rigoros|risolvi|spiega.*dettagl|prove that|step by step/i.test(question) ||
    /analisi (?:matematica|funzionale)|quantistic|elettromagnet|termodinamic|equazioni differenziali|algebra (?:lineare|astratta)|meccanica razionale|econometria|neurofisiologia|biochimica|statistica inferenziale|integral[ei]\b/i.test(question + " " + subject);
  return advanced
    ? { model: process.env.OPENAI_COMPLEX_MODEL || "gpt-6.2-sol", max_output_tokens: 16000 }
    : { model: process.env.OPENAI_MODEL || "gpt-4.1-mini", max_output_tokens: 7000 };
}

export async function requestChat<T>(params: OpenAI.Responses.ResponseCreateParamsNonStreaming,
  pages: OpenAI.Responses.ResponseInputFile[], hasText: boolean, send: () => Promise<T>) {
  try { return await send(); }
  catch (error) {
    if (!(error instanceof OpenAI.APIError) || ![400, 404].includes(error.status ?? 0)) throw error;
    const base = process.env.OPENAI_MODEL || "gpt-4.1-mini";
    const alternate = params.model === base ? process.env.OPENAI_COMPLEX_MODEL || "gpt-6.2-sol" : base;
    const message = Array.isArray(params.input) && params.input[0];
    if (pages.length && hasText && message && "role" in message && message.role === "user" &&
        Array.isArray(message.content) && /invalid_pdf|invalid_file|file_too_large|failed_to_parse_file|context_length_exceeded|pdf/i.test([error.code, error.message].join(' '))) {
      message.content = message.content.filter(part => !pages.some(page => page === part));
      params.instructions += "\nLe pagine PDF originali non sono disponibili. Usa il testo recuperato, segnala il limite e non dedurre dettagli visivi.";
    } else if (alternate !== params.model && (error.code === "model_not_found" || error.param === "model" || error.code === "context_length_exceeded")) {
      params.model = alternate;
    } else throw error;
    console.warn("Chat retry", { code: error.code, requestId: error.requestID, model: params.model });
    return send();
  }
}
