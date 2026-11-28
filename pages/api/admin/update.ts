import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]";
import dbConnect from "@/utils/dbConnect";
import { SessionType } from "@/utils/types";
import Movie from "@/models/Movie";
import Show from "@/models/Show";

interface UpdateRequest {
  id: string;
  type: "movie" | "show";
  data: Partial<{
    imdbId: string;
    title: string;
    image: string;
    imageSmall: string;
    homepage: string;
    updatedAt: string;
    nextUpdatedAt: string;
  }>;
}

const isValidImage = (v: string) => v.length <= 2048 && (/^https?:\/\/\S+$/i.test(v) || /^\/\S+$/.test(v));
const isValidWebUrl = (v: string) => v.length <= 2048 && /^https?:\/\/\S+$/i.test(v);
const parseDate = (v: unknown): Date | null => {
  if (typeof v !== "string") return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  const session: SessionType = await getServerSession(req, res, authOptions);
  if (!session || !session.user?.id) {
    return res.status(401).json({ success: false, message: "Unauthenticated user." });
  } else if (!session?.user?.admin) {
    return res.status(403).json({ success: false, message: "Forbidden." });
  }

  const { id, type, data } = (req.body || {}) as UpdateRequest;
  if (!id || !type || !data || typeof data !== "object") {
    return res.status(400).json({ success: false, message: "Missing required parameters." });
  }
  if (type !== "movie" && type !== "show") {
    return res.status(400).json({ success: false, message: "Invalid type." });
  }

  await dbConnect();
  const $set: Record<string, any> = {};
  const $unset: Record<string, 1> = {};
  const bad = (message: string) => res.status(400).json({ success: false, message });

  if (data.imdbId !== undefined) {
    const imdbId = String(data.imdbId).trim();
    if (!/^tt\d{7,8}$/.test(imdbId)) return bad("Invalid IMDb ID format (expected tt1234567).");
    $set.imdbId = imdbId;
  }

  if (data.title !== undefined) {
    const title = String(data.title).trim();
    if (!title || title.length > 300) return bad("Title must be 1-300 characters.");
    $set.title = title;
  }

  if (data.image !== undefined) {
    const image = String(data.image).trim();
    if (!isValidImage(image)) return bad("Image must be a valid http(s) URL or a /path.");
    $set.image = image;
  }

  if (data.imageSmall !== undefined) {
    const imageSmall = String(data.imageSmall).trim();
    if (imageSmall && !isValidImage(imageSmall)) return bad("Small image must be a valid http(s) URL or a /path.");
    $set.imageSmall = imageSmall;
  }

  if (data.homepage !== undefined) {
    const homepage = String(data.homepage).trim();
    if (!homepage) {
      $unset.homepage = 1;
    } else if (!isValidWebUrl(homepage)) {
      return bad("Homepage must be a valid http(s) URL.");
    } else {
      $set.homepage = homepage;
    }
  }

  if (data.updatedAt !== undefined && data.updatedAt !== null && data.updatedAt !== "") {
    const d = parseDate(data.updatedAt);
    if (!d) return bad("Invalid updatedAt date.");
    $set.updatedAt = d;
  }

  if (data.nextUpdatedAt !== undefined && data.nextUpdatedAt !== null && data.nextUpdatedAt !== "") {
    if (type !== "show") return bad("Only shows have nextUpdatedAt.");
    const d = parseDate(data.nextUpdatedAt);
    if (!d) return bad("Invalid nextUpdatedAt date.");
    $set.nextUpdatedAt = d;
  }

  const update: Record<string, any> = {};
  if (Object.keys($set).length) update.$set = $set;
  if (Object.keys($unset).length) update.$unset = $unset;
  if (Object.keys(update).length === 0) return bad("No valid fields to update.");

  try {
    const Model: any = type === "movie" ? Movie : Show;
    const updated = await Model.findOneAndUpdate({ id }, update, {
      returnDocument: "after",
      runValidators: true,
      timestamps: false,
      projection: {
        id: 1, title: 1, image: 1, imageSmall: 1, imdbId: 1, releaseDate: 1,
        homepage: 1, createdAt: 1, updatedAt: 1, nextUpdatedAt: 1,
      },
    }).lean();

    if (!updated) {
      return res.status(404).json({ success: false, message: `${type} not found.` });
    }

    return res.status(200).json({ success: true, message: `${type} updated.`, item: { ...updated, type } });
  } catch (error: any) {
    console.error("Admin update error:", error);
    if (error.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: "Validation failed",
        errors: Object.values(error.errors).map((e: any) => e.message),
      });
    }
    return res.status(500).json({ success: false, message: "Failed to update" });
  }
}