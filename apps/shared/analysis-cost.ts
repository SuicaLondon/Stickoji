// Integer microdollars at pilot rates. Bound analysis at 40k input and 1536 output
// tokens and embedding at 8192 input tokens, rounding each reservation up.
export const reservation = { analysis: 4800, embedding: 200 }
export const analysisEstimate = reservation.analysis + reservation.embedding
