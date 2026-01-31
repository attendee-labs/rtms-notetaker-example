require("dotenv").config();
const express = require("express");
const axios = require("axios");
const app = express();

const ATTENDEE_API_KEY = process.env.ATTENDEE_API_KEY;

app.use(express.json());

// -------------------------------------
// -------------------------------------
app.post("/", async (req, res) => {
  const { event, payload } = req.body || {};

  // Create RTMS session in Attendee when we receive the RTMS started webhook from Zoom
  if (event === "meeting.rtms_started") {
    const appSession = await axios.post(
      `https://app.attendee.dev/api/v1/app_sessions`,
      { zoom_rtms: payload },
      { headers: { Authorization: `Token ${ATTENDEE_API_KEY}` } }
    );
    console.log("RTMS session created in Attendee");

    // Start polling for transcript updates every 5 seconds
    const transcriptInterval = setInterval(async () => {
      const transcript = await axios.get(
        `https://app.attendee.dev/api/v1/app_sessions/${appSession.id}/transcript`,
        { headers: { Authorization: `Token ${ATTENDEE_API_KEY}` } }
      );
      console.log("Transcript from Attendee: ",transcript);
    }, 5000);

    // Start polling for the media being available every 5 seconds
    const mediaInterval = setInterval(async () => {
      const media = await axios.get(
        `https://app.attendee.dev/api/v1/app_sessions/${appSession.id}/media`,
        { headers: { Authorization: `Token ${ATTENDEE_API_KEY}` } }
      );
      if (media.status === 200) {
        clearInterval(transcriptInterval);
        clearInterval(mediaInterval);
        console.log("Media from Attendee is available: ", media);
      }
    }, 5000);
  }

  res.status(200).send("ok");
});
