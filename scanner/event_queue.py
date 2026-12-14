"""Bounded queue for sampled blockchain observations."""

import queue
import time
import threading
import logging

from collections import OrderedDict

log = logging.getLogger(__name__)


class RecentEventQueue:

    def __init__(
        self,
        maxsize=200,
        max_age=120,
        clock=time.monotonic,
        min_interval=0
    ):

        self.queue = queue.Queue(maxsize=maxsize)
        self.max_age = max_age
        self.clock = clock

        self.seen = OrderedDict()
        self.lock = threading.Lock()

        self.duplicates = 0
        self.dropped = 0
        self.expired = 0
        self.sampled_out = 0
        self.min_interval = max(0, min_interval)
        self.last_admitted = None

        self.last_log = clock()

    def offer(self, signature):

        if not isinstance(signature, str) or not signature:
            return False

        now = self.clock()

        with self.lock:

            while self.seen:

                oldest = next(iter(self.seen))

                if now-self.seen[oldest] <= 300:
                    break

                self.seen.popitem(last=False)

            if signature in self.seen:

                self.duplicates += 1

                return False

            self.seen[signature] = now

            while len(self.seen) > 10000:

                self.seen.popitem(last=False)


            if (
                self.last_admitted is not None
                and now - self.last_admitted
                    < self.min_interval
            ):
                self.sampled_out += 1
                return False

            if self.queue.full():

                try:

                    self.queue.get_nowait()
                    self.queue.task_done()

                    self.dropped += 1

                except queue.Empty:

                    pass

            try:

                self.queue.put_nowait((signature,now))

            except queue.Full:

                self.dropped += 1

                return False

            self.last_admitted = now

            if now-self.last_log >= 60:

                log.info(
                    "SANCTION queue: pending=%d "
                    "duplicates=%d dropped=%d expired=%d",
                    self.queue.qsize(),
                    self.duplicates,
                    self.dropped,
                    self.expired
                )

                self.last_log = now

            return True

    def get(self):

        while True:

            signature, received_at = self.queue.get()

            if self.clock()-received_at <= self.max_age:

                return signature

            self.queue.task_done()

            with self.lock:

                self.expired += 1

    def task_done(self):

        self.queue.task_done()

    def qsize(self):

        return self.queue.qsize()
