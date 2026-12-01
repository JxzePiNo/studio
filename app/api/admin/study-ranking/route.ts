import { AggregateField } from "@google-cloud/firestore";
import { NextResponse } from "next/server";
import { adminGuard } from "@/lib/admin-server";
import type { AdminStudyRank } from "@/lib/admin-types";
import { services } from "@/lib/firebase-server";
import { apiError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const identity = await adminGuard(request);
  if (identity instanceof Response) return identity;
  try {
    const { auth, db } = services();
    const ranking: AdminStudyRank[] = [];
    let token: string | undefined;
    do {
      const page = await auth.listUsers(1000, token);
      for (let offset = 0; offset < page.users.length; offset += 25) {
        const batch = await Promise.all(page.users.slice(offset, offset + 25).map(async user => {
          const sessions = db.collection("users").doc(user.uid).collection("studySessions");
          const total = await sessions.aggregate({ durationMs: AggregateField.sum("durationMs") }).get();
          return { uid: user.uid, name: user.displayName || "", email: user.email || "", durationMs: total.data().durationMs };
        }));
        ranking.push(...batch);
      }
      token = page.pageToken;
    } while (token);
    ranking.sort((a, b) => b.durationMs - a.durationMs || a.uid.localeCompare(b.uid));
    return NextResponse.json(ranking, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return apiError(error); }
}
