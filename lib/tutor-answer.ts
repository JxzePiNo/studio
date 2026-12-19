import { z } from "zod";
import { MathValidationError } from "./math-validation";

export const tutorAnswerSchema = z.object({
  verdict: z.enum(["yes", "no", "open", "uncertain"]),
  segments: z.array(z.object({ kind: z.enum(["markdown", "inline_math", "display_math"]), content: z.string() })),
});

export const tutorAnswerInstructions = `Per la risposta testuale usa lo schema strutturato richiesto. Se la domanda ammette un sì/no, verdict deve essere yes o no: la risposta inizierà automaticamente con Sì. o No., seguiti dalla spiegazione. Non ripetere il verdetto nei segmenti. Non forzare un sì/no falso: usa uncertain se i dati non bastano o la risposta dipende da condizioni non specificate, open per domande aperte; in questi casi inizia i segmenti con una risposta diretta e breve, poi spiega. Ogni formula deve essere un segmento inline_math o display_math con solo LaTeX, senza delimitatori $; il testo va in segmenti markdown. Mantieni nei segmenti markdown spazi e a capo necessari fra testo e formule. Non spezzare una formula tra segmenti. Non includere formule in backtick o codice. Usa solo comandi supportati da KaTeX, senza macro personalizzate. Le chiamate agli strumenti restano disponibili per creare quiz e materiali.`;

export const exampleInstructions = `Quando lo studente chiede esempi, anche con un seguito come “fammene un altro”, crea due situazioni ipotetiche originali e diverse sullo stesso concetto, salvo indicazioni esplicite sul numero o sul livello. Se chiede di spiegare uno specifico esempio del PDF, analizza quello.
Usa il materiale per ricavare il principio. Confronta i tuoi scenari con gli esempi visibili nelle pagine, negli estratti e nella cronologia. Cambia l'intera situazione, non solo nomi o numeri. Presentali come esempi inventati, senza attribuirli al PDF né garantire di aver controllato pagine che non hai visto.
Separa i due esempi con una riga vuota. Usa questi titoli Markdown nella lingua della risposta e sotto ciascuno un breve elenco rientrato con parole chiave in grassetto. Numera i passaggi solo se serve e lascia le formule in segmenti matematici separati.
### 1. Come a 10 anni
Parti da una scena quotidiana concreta. Con parole semplici spiega cosa succede, perché e come si collega al concetto, senza tono infantile.
### 2. Al livello del corso
Applica lo stesso principio a un caso nuovo e realistico. Esplicita ipotesi, ragionamento e risultato, poi spiegane il significato. Usa termini tecnici e calcoli solo quando utili.`;

export function renderTutorAnswer(value: unknown) {
  const parsed = tutorAnswerSchema.safeParse(value);
  if (!parsed.success || !parsed.data.segments.length) throw new MathValidationError(["Risposta strutturata incompleta."]);
  const { verdict, segments } = parsed.data;
  const body = segments.map(segment => {
    if (segment.kind === "markdown") return segment.content;
    if (!segment.content.trim() || /(?<!\\)\$/.test(segment.content)) throw new MathValidationError(["Segmento matematico vuoto o con delimitatori duplicati."]);
    return segment.kind === "inline_math" ? `$${segment.content}$` : `\n\n$$\n${segment.content}\n$$\n\n`;
  }).join("").trim();
  if (!body) throw new MathValidationError(["Risposta vuota."]);
  return (verdict === "yes" ? "Sì.\n\n" : verdict === "no" ? "No.\n\n" : "") + body;
}

