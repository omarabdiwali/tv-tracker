import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]";
import dbConnect from "@/utils/dbConnect";
import { SessionType } from "@/utils/types";
import Movie from "@/models/Movie";
import Show from "@/models/Show";

type Kind = "all" | "movie" | "show";

const PROJECTION = {
  id: 1, title: 1, image: 1, imageSmall: 1, imdbId: 1, releaseDate: 1,
  homepage: 1, createdAt: 1, updatedAt: 1, nextUpdatedAt: 1,
};
const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  const session: SessionType = await getServerSession(req, res, authOptions);
  if (!session || !session.user?.id) {
    return res.status(401).json({ success: false, message: "Unauthenticated user." });
  } else if (!session?.user?.admin) {
    return res.status(403).json({ success: false, message: "Forbidden." });
  }

  await dbConnect();
  const mode = (req.query.type as string) || "missingImdbs";
  const kindRaw = (req.query.kind as string) || "all";
  const kind: Kind = kindRaw === "movie" || kindRaw === "show" ? kindRaw : "all";
  const limitNum = Math.min(Math.max(parseInt(req.query.limit as string, 10) || 50, 1), 100);

  const wantMovies = kind === "all" || kind === "movie";
  const wantShows = kind === "all" || kind === "show";

  try {
    if (mode === "search") {
      const q = ((req.query.q as string) || "").trim();
      if (q.length < 2) {
        return res.status(200).json({ search: { items: [] } });
      }

      const query: any = {
        $or: [
          { title: { $regex: escapeRegex(q), $options: "i" } },
          { id: q },
          ...(/^tt\d+$/.test(q) ? [{ imdbId: q }] : []),
        ],
      };

      const [movies, shows] = await Promise.all([
        wantMovies ? Movie.find(query, PROJECTION).sort({ title: 1 }).limit(limitNum).lean() : [],
        wantShows ? Show.find(query, PROJECTION).sort({ title: 1 }).limit(limitNum).lean() : [],
      ]);

      const items = [
        ...movies.map((m: any) => ({ ...m, type: "movie" as const })),
        ...shows.map((s: any) => ({ ...s, type: "show" as const })),
      ]
        .sort((a, b) => (a.title || "").localeCompare(b.title || ""))
        .slice(0, limitNum);

      return res.status(200).json({ search: { items } });
    }

    const cursorStr = req.query.cursor as string | undefined;
    const missingFilter = { $or: [{ imdbId: null }, { imdbId: "" }] };
    const buildQuery = () => {
      const query: any = { ...missingFilter };
      if (cursorStr) query._id = { $gt: cursorStr };
      return query;
    };

    const [moviesMissing, showsMissing, movieTotal, showTotal] = await Promise.all([
      wantMovies ? Movie.find(buildQuery(), PROJECTION).sort({ _id: 1 }).limit(limitNum + 1).lean() : [],
      wantShows ? Show.find(buildQuery(), PROJECTION).sort({ _id: 1 }).limit(limitNum + 1).lean() : [],
      !cursorStr && wantMovies ? Movie.countDocuments(missingFilter) : 0,
      !cursorStr && wantShows ? Show.countDocuments(missingFilter) : 0,
    ]);

    const combined = [
      ...moviesMissing.map((m: any) => ({ ...m, type: "movie" as const })),
      ...showsMissing.map((s: any) => ({ ...s, type: "show" as const })),
    ].sort((a, b) => a._id.toString().localeCompare(b._id.toString()));

    const hasMore = combined.length > limitNum;
    const page = combined.slice(0, limitNum);

    return res.status(200).json({
      missingImdbs: {
        items: page,
        nextCursor: hasMore && page.length > 0 ? page[page.length - 1]._id.toString() : undefined,
        hasMore,
        total: cursorStr ? undefined : movieTotal + showTotal,
      },
    });
  } catch (error) {
    console.error("Admin items fetch error:", error);
    return res.status(500).json({ success: false, message: "Failed to fetch data" });
  }
}