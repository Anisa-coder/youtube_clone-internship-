import mongoose from "mongoose";
import User from "../model/user.js";
import Comment from "../model/comment.js";
import CommentReaction from "../model/comment-reaction.js";

export const COMMENT_EDIT_WINDOW_MS = 15 * 60 * 1000;

export async function resolveMentions(text) {
  const usernames = [...new Set([...text.matchAll(/@([a-z0-9_]{3,30})\b/gi)].map(match => match[1].toLowerCase()))];
  if (!usernames.length) return [];
  return User.find({ username: { $in: usernames } }).select("_id username");
}

export function serializeComment(comment, { likes = 0, dislikes = 0, replyCount = 0, myReaction = null, mentions = [] } = {}) {
  const author = comment.author || comment.user;
  return {
    id: String(comment._id), videoId: String(comment.video),
    parentCommentId: comment.parentComment ? String(comment.parentComment) : null,
    text: comment.deletedAt || comment.moderationStatus === "hidden" ? "" : comment.text,
    createdAt: comment.createdAt, editedAt: comment.editedAt || null,
    editExpiresAt: new Date(new Date(comment.createdAt).getTime() + COMMENT_EDIT_WINDOW_MS),
    deleted: Boolean(comment.deletedAt), hidden: comment.moderationStatus === "hidden", version: comment.version ?? 0,
    likes: comment.deletedAt || comment.moderationStatus === "hidden" ? 0 : likes, dislikes: comment.deletedAt || comment.moderationStatus === "hidden" ? 0 : dislikes, replyCount,
    myReaction: comment.deletedAt || comment.moderationStatus === "hidden" ? null : myReaction,
    mentions: comment.deletedAt || comment.moderationStatus === "hidden" ? [] : comment.mentionHandles?.length ? comment.mentionHandles : mentions.map(user => user.username),
    author: {
      id: String(author._id), username: author.username || `user_${author._id}`, name: author.name,
      picture: author.picture || author.googlePicture || "",
      country: author.displayCountry === false ? "" : author.country || "",
    },
  };
}

export async function listComments({ videoId, parentCommentId = null, sort = "newest", page, limit, skip, userId }) {
  const match = { video: new mongoose.Types.ObjectId(videoId), parentComment: parentCommentId ? new mongoose.Types.ObjectId(parentCommentId) : null };
  const sortOrders = {
    newest: { createdAt: -1, _id: -1 },
    oldest: { createdAt: 1, _id: 1 },
    most_liked: { likes: -1, createdAt: -1, _id: -1 },
    most_relevant: { relevance: -1, createdAt: -1, _id: -1 },
  };
  const rows = await Comment.aggregate([
    { $match: match },
    { $lookup: { from: "commentreactions", let: { commentId: "$_id" }, pipeline: [
      { $match: { $expr: { $eq: ["$comment", "$$commentId"] } } },
      { $group: { _id: null, likes: { $sum: { $cond: [{ $eq: ["$type", "like"] }, 1, 0] } }, dislikes: { $sum: { $cond: [{ $eq: ["$type", "dislike"] }, 1, 0] } } } },
    ], as: "reactionStats" } },
    { $lookup: { from: "comments", let: { commentId: "$_id" }, pipeline: [
      { $match: { $expr: { $eq: ["$parentComment", "$$commentId"] } } },
      { $count: "count" },
    ], as: "replies" } },
    { $addFields: {
      likes: { $ifNull: [{ $arrayElemAt: ["$reactionStats.likes", 0] }, 0] },
      dislikes: { $ifNull: [{ $arrayElemAt: ["$reactionStats.dislikes", 0] }, 0] },
      replyCount: { $ifNull: [{ $arrayElemAt: ["$replies.count", 0] }, 0] },
    } },
    { $addFields: { relevance: { $add: [{ $subtract: ["$likes", "$dislikes"] }, { $multiply: ["$replyCount", 2] }] } } },
    { $sort: sortOrders[sort] }, { $skip: skip }, { $limit: limit },
    { $lookup: { from: "users", localField: "user", foreignField: "_id", as: "author" } },
    { $unwind: "$author" },
  ]);
  const ids = rows.map(row => row._id);
  const mentionIds = [...new Set(rows.flatMap(row => (row.mentions || []).map(String)))];
  const [reactions, mentionedUsers] = await Promise.all([
    userId && ids.length ? CommentReaction.find({ user: userId, comment: { $in: ids } }).select("comment type") : [],
    mentionIds.length ? User.find({ _id: { $in: mentionIds } }).select("_id username") : [],
  ]);
  const byReaction = new Map(reactions.map(reaction => [String(reaction.comment), reaction.type]));
  const byMention = new Map(mentionedUsers.map(user => [String(user._id), user]));
  const items = rows.map(row => serializeComment(row, {
    likes: row.likes, dislikes: row.dislikes, replyCount: row.replyCount,
    myReaction: byReaction.get(String(row._id)) || null,
    mentions: (row.mentions || []).map(id => byMention.get(String(id))).filter(Boolean),
  }));
  return { items, page, limit };
}
