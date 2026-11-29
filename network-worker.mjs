import {searchMapDay} from './network.mjs';

self.onmessage = ({data: {day, origin, destination, earliest, catalog}}) => {
  self.postMessage(searchMapDay(day, origin, destination, earliest, catalog));
};
