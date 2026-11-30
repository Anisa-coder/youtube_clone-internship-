import { videos } from "@/lib/videos";

export const dummyProfile = {
  channelName: "Wildly Simple",
  handle: "@wildlysimple",
  bio: "Small adventures, cozy spaces, and a simpler way of living. Join us for cabin builds, weekend escapes, and everyday inspiration.",
  country: "India",
  language: "English",
};

export type UploadedVideo = {
  id: string;
  title: string;
  description: string;
  createdAt?: string;
  file?: Blob;
  src?: string;
  image?: string;
  views?: string;
  age?: string;
};

export const dummyVideos: UploadedVideo[] = [
  videos[0],
  { ...videos[0], id: "slow-morning", title: "A Slow Morning at the Cabin", description: "Coffee, fresh air, and a peaceful start to the day.", views: "128K views", age: "5 days ago" },
  { ...videos[0], id: "weekend-escape", title: "A Weekend Away from Everything", description: "Taking a break and finding inspiration outdoors.", views: "342K views", age: "1 week ago" },
  { ...videos[0], id: "cozy-corner", title: "Turning an Empty Corner into a Cozy Space", description: "Simple touches that make a small space feel like home.", views: "86K views", age: "2 weeks ago" },
  { ...videos[0], id: "cabin-lessons", title: "What Building a Cabin Taught Me", description: "The lessons, surprises, and favorite moments from our build.", views: "215K views", age: "1 month ago" },
  { ...videos[0], id: "simple-living", title: "Little Habits for a Simpler Life", description: "Making room for the things that matter most.", views: "97K views", age: "1 month ago" },
];
