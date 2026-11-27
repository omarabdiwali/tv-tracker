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
  data: Partial<{ imdbId: string; title: string; image: string; imageSmall: string }>;
}

const isValidUrl = (v: string) => v.length <= 2048 && (/^https?:\/\/\S+$/i.test(v) || /^\/\S+$/.test(v));

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  const session: SessionType = await getServerSession(req, res, authOptions);
  const { id, type, data } = (req.body || {}) as UpdateRequest;

  if (!session || !session.user?.id || !id || !type || !data || typeof data !== "object") {
    return res.status(400).json({ success: false, message: "Missing required parameters." });
  } else if (!session?.user?.admin) {
    return res.status(403).json({ success: false, message: "Forbidden." });
  }

  if (type !== "movie" && type !== "show") {
    return res.status(400).json({ success: false, message: "Invalid type." });
  }

  await dbConnect();
  const $set: Record<string, string> = {};

  if (data.imdbId !== undefined) {
    const imdbId = String(data.imdbId).trim();
    if (!/^tt\d{7,8}$/.test(imdbId)) {
      return res.status(400).json({ success: false, message: "Invalid IMDb ID format (expected tt1234567)." });
    }
    $set.imdbId = imdbId;
  }

  if (data.title !== undefined) {
    const title = String(data.title).trim();
    if (!title || title.length > 300) {
      return res.status(400).json({ success: false, message: "Title must be 1-300 characters." });
    }
    $set.title = title;
  }

  if (data.image !== undefined) {
    const image = String(data.image).trim();
    if (!isValidUrl(image)) {
      return res.status(400).json({ success: false, message: "Image must be a valid http(s) URL or a /path." });
    }
    $set.image = image;
  }

  if (data.imageSmall !== undefined) {
    const imageSmall = String(data.imageSmall).trim();
    if (imageSmall && !isValidUrl(imageSmall)) {
      return res.status(400).json({ success: false, message: "Small image must be a valid http(s) URL or a /path." });
    }
    $set.imageSmall = imageSmall;
  }

  if (Object.keys($set).length === 0) {
    return res.status(400).json({ success: false, message: "No valid fields to update." });
  }

  try {
    const Model: any = type === "movie" ? Movie : Show;

    const updated = await Model.findOneAndUpdate(
      { id },
      { $set },
      {
        returnDocument: "after",
        runValidators: true,
        timestamps: false,
        projection: { id: 1, title: 1, image: 1, imageSmall: 1, imdbId: 1, releaseDate: 1 },
      }
    ).lean();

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