import { chapterWordPaginationTextChunks } from "./segments.js";

self.onmessage = ({ data }) => {
  self.postMessage(data.map(text => chapterWordPaginationTextChunks(text)));
};
