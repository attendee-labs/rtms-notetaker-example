require("dotenv").config();
const express = require("express");
const axios = require("axios");
const app = express();

const ATTENDEE_API_KEY = process.env.ATTENDEE_API_KEY;
const ATTENDEE_API_AUTH_HEADER = { Authorization: `Token ${ATTENDEE_API_KEY}` };

app.use(express.json());

// Listen for Zoom Webhooks
app.post("/", async (req, res) => {
  const { event, payload } = req.body || {};

  // Create RTMS session in Attendee when we receive the RTMS started webhook from Zoom
  if (event === "meeting.rtms_started") {
    const { data: appSession } = await axios.post(
      `https://app.attendee.dev/api/v1/app_sessions`,
      { zoom_rtms: payload },
      { headers: ATTENDEE_API_AUTH_HEADER }
    );
    console.log("Received RTMS started webhook from Zoom. Created RTMS session in Attendee", appSession);
  }

  res.status(200).send("ok");
});

// Listen for Attendee Webhooks
app.post("/attendee-webhook", async (req, res) => {
  const body = req.body;

  const { trigger, data, app_session_id } = body;

  if (trigger === "transcript.update") {
    console.log("Transcript update from Attendee:", {
      speaker: data.speaker_name,
      transcript: data.transcription.transcript,
    });
  }

  if (trigger === "bot.state_change" && data.new_state === "ended") {
    // Make request to Attendee API to get the media URL
    const {data: media} = await axios.get(
      `https://app.attendee.dev/api/v1/app_sessions/${app_session_id}/media`,
      { headers: ATTENDEE_API_AUTH_HEADER }
    );
    console.log("Media URL from Attendee:", media.url);
  }

  res.status(200).send("ok");
});

app.listen(5005, () => console.log(`Listening on port 5005`));