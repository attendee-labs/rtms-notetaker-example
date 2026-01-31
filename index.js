require("dotenv").config();
const express = require("express");
const axios = require("axios");
const app = express();

const ATTENDEE_API_KEY = process.env.ATTENDEE_API_KEY;
const ATTENDEE_API_AUTH_HEADER = { Authorization: `Token ${ATTENDEE_API_KEY}` };

app.use(express.json());

// -------------------------------------
// -------------------------------------
app.post("/", async (req, res) => {
  const { event, payload } = req.body || {};

  // Create RTMS session in Attendee when we receive the RTMS started webhook from Zoom
  if (event === "meeting.rtms_started") {
    const { data: appSession } = await axios.post(
      `https://app.attendee.dev/api/v1/app_sessions`,
      { zoom_rtms: payload },
      { headers: ATTENDEE_API_AUTH_HEADER }
    );
    console.log("RTMS session created in Attendee", appSession);

    // Start polling for transcript updates every 2.5 seconds
    let transcriptPollUpdatedAt = new Date().toISOString();
    const transcriptInterval = setInterval(async () => {
      let nextTranscriptPollUpdatedAt = new Date().toISOString();
      const {data: transcript} = await axios.get(
        `https://app.attendee.dev/api/v1/app_sessions/${appSession.id}/transcript?updated_after=${transcriptPollUpdatedAt}`,
        { headers: ATTENDEE_API_AUTH_HEADER }
      );
      transcriptPollUpdatedAt = nextTranscriptPollUpdatedAt;

      if (transcript.length > 0) {
        console.log("Transcript from Attendee", transcript);
      }
    }, 2500);

    // Start polling for the media being available every 5 seconds
    const mediaInterval = setInterval(async () => {
      try {
        const {data: media} = await axios.get(
          `https://app.attendee.dev/api/v1/app_sessions/${appSession.id}/media`,
          { headers: ATTENDEE_API_AUTH_HEADER }
        );
        clearInterval(transcriptInterval);
        clearInterval(mediaInterval);
        console.log("Media from Attendee", media.url);
      } catch (error) {
        // Media not available yet
      }
    }, 5000);
  }

  res.status(200).send("ok");
});

app.listen(5005, () => console.log(`Listening on port 5005`));