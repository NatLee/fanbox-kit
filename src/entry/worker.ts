import { startWorker } from '../worker/start.ts';
import { createWorkshop } from '../workshop/duties.ts';

startWorker(createWorkshop);
