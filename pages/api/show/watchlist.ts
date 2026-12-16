import type { NextApiRequest, NextApiResponse } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]";
import Users from '@/models/Users'
import { IShow, UserShow, ShowWatchlist, SessionType, EpisodeObjType, ProgressType, SeasonData } from "@/utils/types";
import dbConnect from "@/utils/dbConnect";
import Show from "@/models/Show";
import { getNextEpisodeNumber, hasValue, DEFAULT_IMG } from "@/utils/util";
import { createHash } from "crypto";
import { Types } from "mongoose";
import UserShows from "@/models/UserShows";

type ObjType = {
  [id: string] : UserShow
}

type UpdatedShowsResult = {
  fetchSuccess: boolean;
  data: any;
} | {
  fetchSuccess: boolean;
  data: undefined;
}

const getUpdatedShows = async (timeLength: string) : Promise<UpdatedShowsResult> => {
  const url = `https://api.tvmaze.com/updates/shows?since=${timeLength}`;
  return fetch(url).then(res => res.json()).then(data => {
    return { fetchSuccess: true, data };
  }).catch(_ => {
    return { fetchSuccess: false, data: undefined };
  })
}

const nextEpisodeInFuture = (nextEpisode: string) => {
  const dayOld = new Date();
  dayOld.setDate(dayOld.getDate() - 1);
  const dayOldTime = dayOld.getTime();
  
  const startIndex = nextEpisode.indexOf(' / ');
  const dateString = startIndex != -1 ? nextEpisode.slice(startIndex + 3) : null;
  if (!dateString) return false;
  return new Date(dateString as string).getTime() > dayOldTime;
}

const checkIfPassed = (show: IShow) => {
  const nextEpisode = show.nextEpisode;
  const status = show.status;
  const refresh = 86400000 / 4;
  const currentTime = new Date().getTime();
  const updatedAt = show.nextUpdatedAt;

  if (!status || status == 'Ended') return false;
  if (nextEpisode && nextEpisodeInFuture(nextEpisode)) return false;
  if (!updatedAt) return true;

  return (currentTime - new Date(updatedAt).getTime()) >= refresh;
}

const parseEpisodeInfo = (data: any) => {
  if (!data) return;
  const season = data.season;
  const episode = data.number;
  const airdate = data.airdate;
  if (!hasValue(season) || !hasValue(episode) || !hasValue(airdate)) return;

  const episodeString = `${episode}`.padStart(2, '0');
  return `${season}x${episodeString} / ${airdate}`
}

const getEpisodesAndImage = async (showId: string, prevImg: string, prevImgSmall: string) => {
  const url = `https://api.tvmaze.com/shows/${showId}?embed[]=nextepisode&embed[]=previousepisode`;
  return fetch(url).then(res => res.json()).then(data => {
    if (!isNaN(parseInt(data.status))) return { success: false };
    const status = data.status;
    const title = data.title;
    const image = data.image?.original || data.image?.medium || prevImg;
    const imageSmall = data.image?.medium || data.image?.original || prevImgSmall;
    const lastEpisode = parseEpisodeInfo(data._embedded?.previousepisode);
    const nextEpisode = parseEpisodeInfo(data._embedded?.nextepisode);
    return { success: true, status, title, lastEpisode, nextEpisode, image, imageSmall };
  })
}

const squishRLE = (rle: number[][], episodeInfo: Map<number, string>): ProgressType => {
  if (!rle.length) return [];
  const sorted = [...rle].sort((a, b) => a[1] - b[1]);
  const merged: ProgressType = [];
  let [val, start, count] = sorted[0];

  for (let i = 1; i < sorted.length; i++) {
    const [currVal, currStart, currCount] = sorted[i];
    const expectedStart = start + count;

    if (currVal === val && currStart === expectedStart) {
      count += currCount;
    } else {
      const lastEp = start + count - 1;
      merged.push([val, start, count, episodeInfo.get(lastEp)]);
      val = currVal;
      start = currStart;
      count = currCount;
    }
  }

  const lastEp = start + count - 1;
  merged.push([val, start, count, episodeInfo.get(lastEp)]);
  return merged;
};

const progressRLE = (actions: EpisodeObjType, seasons?: SeasonData) : ProgressType => {
  const ids = Object.keys(actions);
  
  if (ids.length == 0 || !seasons) return [];
  const indexes = new Map<string, number>();
  const episodeInfo = new Map<number, string>();
  let count = 0;
  
  for (const [season, seasonInfo] of Object.entries(seasons)) {
    for (const ep of seasonInfo.episodes) {
      const episodeString = `${ep.number}`.padStart(2, '0');
      const lastEpInfo = `${season}x${episodeString}`;
      
      indexes.set(`${ep.id}`, count);
      episodeInfo.set(count, lastEpInfo);
      count += 1
    }
  }

  const rle = [];
  const current = { val: 0, start: 0, count: 0 };

  for (const id of ids) {
    const thisAction = actions[id];
    const thisIdx = indexes.get(id)!
    if (thisAction == 1) continue;
    
    if (!current.val) {
      current.val = thisAction;
      current.start = thisIdx;
      current.count = 1;
      continue;
    }

    if (thisIdx == current.start + current.count) {
      current.count += 1;
    } else {
      rle.push([ current.val, current.start, current.count ]);
      current.val = thisAction;
      current.start = thisIdx;
      current.count = 1;
    }
  }

  if (current.val == 2) {
    rle.push([ current.val, current.start, current.count ]);
  }

  return squishRLE(rle, episodeInfo);
}

const getHash = (obj: EpisodeObjType) => {
  const stringified = JSON.stringify(obj);
  return createHash('sha256').update(stringified).digest('hex');
}

const getSeasons = async (id: Types.ObjectId) => {
  return await Show.findById(id, 'seasons').lean();
} 

// Categories are as follows:
// 0 - In Progress
// 1 - Up-to-Date
// 2 - Unwatched
// 3 - Completed (watched all available episodes, with no next episode date set)

const addCategory = async (userId: string, shows: IShow[], userShows: ObjType) => {
  const populated: ShowWatchlist[] = [];
  const itemsToUpdate = [];
  const showsToUpdate = [];
  
  let dayShows: UpdatedShowsResult | undefined = undefined;
  let weekShows: UpdatedShowsResult | undefined = undefined;

  for (const show of shows) {
    let category = 0;
    let progress: ProgressType = [];

    const info = userShows[show.id];
    if (!info || (!info.saved && !info.completed)) continue;

    if (checkIfPassed(show)) {
      const lastUpdateTime = show.nextUpdatedAt ? new Date(show.nextUpdatedAt).getTime() : 0;
      const timeDiff = new Date().getTime() - lastUpdateTime;
      let fetchInfo = true;
      
      if (timeDiff < 86400000) {
        dayShows = dayShows ?? await getUpdatedShows("day");
        const lastUpdate: number | undefined = !dayShows.fetchSuccess ? undefined : dayShows.data[show.id];
        fetchInfo = !dayShows.fetchSuccess ? true : !lastUpdate ? false : lastUpdateTime < lastUpdate * 1000;
      } else if (timeDiff < 86400000 * 7) {
        weekShows = weekShows ?? await getUpdatedShows("week");
        const lastUpdate: number | undefined = !weekShows.fetchSuccess ? undefined : weekShows.data[show.id];
        fetchInfo = !weekShows.fetchSuccess ? true : !lastUpdate ? false : lastUpdateTime < lastUpdate * 1000;
      }

      // workaround, as now nextEpisode changes are not being shown in the TVMaze updates api hook
      if (!fetchInfo && show.status != "Ended") {
        const refresh = 86400000 / 4;
        const currentTime = new Date().getTime();
        const updatedAt = show.nextUpdatedAt ? show.nextUpdatedAt : new Date().getTime();
        const needsRefresh = (currentTime - new Date(updatedAt).getTime()) >= refresh;
        
        if (needsRefresh && show.nextEpisode && !nextEpisodeInFuture(show.nextEpisode)) {
          fetchInfo = true;
        }
      }

      if (fetchInfo) {
        const { success, status, title, lastEpisode, nextEpisode, image, imageSmall } = await getEpisodesAndImage(show.id, show.image, show.imageSmall);
        if (success) {
          show.title = title ? title : show.title;
          show.nextEpisode = nextEpisode ? nextEpisode : null;
          show.lastEpisode = lastEpisode ? lastEpisode : null;
          show.status = status || show.status;
          show.image = image || show.image;
          show.imageSmall = imageSmall || show.imageSmall;
          show.nextUpdatedAt = new Date();
          
          const update = {
            $set: {
              title: show.title,
              nextEpisode: show.nextEpisode,
              lastEpisode: show.lastEpisode,
              status: show.status,
              image: show.image,
              imageSmall: show.imageSmall,
              nextUpdatedAt: show.nextUpdatedAt
            }
          }

          showsToUpdate.push({
            updateOne: {
              filter: { id: show.id },
              update
            }
          })
        }
      } else {
        showsToUpdate.push({
          updateOne: {
            filter: { id: show.id },
            update: { $set: { nextUpdatedAt: new Date() } }
          }
        })
      }
    }

    if (info.episodes) {
      const checkHash = getHash(info.episodes);
      if (checkHash == info.lastHash) {
        progress = info.progress ?? [];
      } else {
        const showEps = await getSeasons(show._id);
        progress = progressRLE(info.episodes, showEps.seasons);
        itemsToUpdate.push({
          updateOne: {
            filter: { userId, showId: show.id },
            update: { $set: { lastHash: checkHash, progress } }
          }
        })
      }
    }
    
    const actionsCount = info.episodes ? Object.keys(info.episodes).length : 0;
    const nextEpNumber = getNextEpisodeNumber(show.nextEpisode, show.seasonEpisodeCount);
    
    if (actionsCount == 0) {
      category = 2;
    } else {
      const isUptoDate = nextEpNumber == actionsCount + 1 || nextEpNumber == actionsCount;
      category = isUptoDate ? 1 : actionsCount == show.episodeCount ? 3 : 0;
    }

    populated.push({
      id: show.id,
      image: show.image,
      imageSmall: show.imageSmall,
      title: show.title,
      releaseDate: show.releaseDate,
      nextEpisode: show.nextEpisode,
      lastEpisode: show.lastEpisode,
      status: show.status,
      episodeCount: show.episodeCount,
      rating: info.rating,
      saved: info.saved,
      completed: info.completed,
      nextEpisodeNumber: nextEpNumber,
      progress,
      category
    });
  }

  if (itemsToUpdate.length) await UserShows.bulkWrite(itemsToUpdate);
  if (showsToUpdate.length) await Show.bulkWrite(showsToUpdate, { timestamps: false });
  return populated;
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method != "GET") return res.status(200).json({ success: false, message: 'Method not allowed.' });
  const session: SessionType = await getServerSession(req, res, authOptions);
  if (!session || !session.user?.id) return res.status(200).json({ success: false, message: 'Unauthenticated user.' });

  await dbConnect();
  const showFields = 'id image imageSmall title episodeCount releaseDate nextEpisode lastEpisode nextUpdatedAt status seasonEpisodeCount';
  const [user, userShows] = await Promise.all([
    Users.exists({ _id: session.user.id }),
    UserShows.find({ userId: session.user.id }).lean(),
  ])

  if (!user) return res.status(200).json({ success: false, message: 'Unauthenticated user.' });
  const showObj: ObjType = userShows.reduce((acc: ObjType, show) => {
    acc[show.showId] = show;
    return acc;
  }, {})

  const showIds = Object.keys(showObj);
  const shows = await Show.find({ id: { $in: showIds } }, showFields).lean();
  const formatted = await addCategory(session.user.id, shows, showObj);
  return res.status(200).json({ success: true, shows: formatted });
}