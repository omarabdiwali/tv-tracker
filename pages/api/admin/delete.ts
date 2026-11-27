import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]";
import dbConnect from "@/utils/dbConnect";
import { SessionType } from "@/utils/types";
import Movie from "@/models/Movie";
import Show from "@/models/Show";
import UserMovies from "@/models/UserMovies";
import UserShows from "@/models/UserShows";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "DELETE") {
    return res.status(405).json({ success: false, message: "Method not allowed" });
  }

  const session: SessionType = await getServerSession(req, res, authOptions);
  const { id, type } = (req.body || {}) as { id?: string; type?: "movie" | "show" };

  if (!session || !session.user?.id || !id || !type) {
    return res.status(400).json({ success: false, message: "Missing required parameters." });
  } else if (!session?.user?.admin) {
    return res.status(403).json({ success: false, message: "Forbidden." });
  } else if (type !== "movie" && type !== "show") {
    return res.status(400).json({ success: false, message: "Invalid type." });
  }

  await dbConnect();
  try {
    const Model: any = type === "movie" ? Movie : Show;
    const UserModel: any = type === "movie" ? UserMovies : UserShows;
    const query = type === "show" ? { "showId": id } : { "movieId": id };
    
    const isSaved = await UserModel.exists(query);
    if (isSaved) { 
      return res.status(400).json({ success: false, message: `Item has been saved by a user.` });
    }
    
    const deleted = await Model.findOneAndDelete({ id }).lean();
    if (!deleted) {
      return res.status(404).json({ success: false, message: `${type} not found.` });
    }

    return res.status(200).json({ success: true, message: `${type} deleted.` });
  } catch (error) {
    console.error("Admin delete error:", error);
    return res.status(500).json({ success: false, message: "Failed to delete" });
  }
}