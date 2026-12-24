# Telegram AI Designer Agent on Make

You send a message to your Telegram bot, a Make AI Agent decides what to make, and the finished design (or a text answer) comes back in the same Telegram chat.

```
Telegram message → Webhook → Settings → [Run an agent] → Agent result → Router
                                                                         ├─ image brief → OpenAI image → Telegram photo
                                                                         └─ text only   → Telegram message
```

## 1. Import the blueprint

1. In Make, go to **Scenarios → Create a new scenario**.
2. Open the **⋯** menu at the bottom, choose **Import Blueprint**, and pick `telegram-ai-designer-agent.blueprint.json`.
3. Click module **1 (Webhooks)** → **Add**, name it `telegram-designer`, then **Save**. Copy the webhook URL.

## 2. Fill in the settings (module 2)

| Variable | Value |
|---|---|
| `telegram_bot_token` | Your bot token from **@BotFather** |
| `openai_api_key` | Your OpenAI API key |
| `image_model` | `gpt-image-1.5`, or an image model listed in your OpenAI account |
| `image_size` | `1024x1024` (square), `1024x1536` (portrait/story) or `1536x1024` (landscape) |

## 3. Connect Telegram to the webhook (once)

Open this link in your browser, replacing both parts:

```
https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook?url=<YOUR_MAKE_WEBHOOK_URL>
```

It should answer `"Webhook was set"`.

Note: a bot can have only one webhook. If the same bot is also used in Flowbase or in Make's own *Telegram Bot → Watch Updates* module, use a separate bot for this scenario.

## 4. Add the Make AI Agent

1. Right-click the link between module **2** and module **3** → **Add a module** → search **Make AI Agent (New)** → **Run an agent**.
2. Fill it in:
   - **Connection:** Make's AI Provider, or your OpenAI connection.
   - **Model:** any chat model.
   - **Input:** map `2. user_message`.
   - **Conversation ID:** map `2. chat_id`. The agent then remembers each chat.
   - **Instructions:** paste the text below.
   - **Advanced settings → Response format:** `Data structure`, with three **Text** fields: `reply`, `image_prompt`, `caption`.
3. Open module **3 (Agent result)** and map the agent's outputs:
   - `reply` → agent output **reply**
   - `image_prompt` → agent output **image_prompt**
   - `caption` → agent output **caption**

   (Delete the placeholder text that is there now.)

### Instructions to paste into the agent

```
You are the in-house graphic designer for our brand, chatting with the team on Telegram.

BRAND
- Name: Acme Coffee
- Colours: primary #1E3A8A, accent #F59E0B, text #111827, background #FFFFFF
- Font style: modern bold sans-serif (Montserrat-like)
- Look: clean, premium, warm, plenty of white space

WHAT TO DO
When the message asks for a design (post, story, ad, banner, flyer, thumbnail):
- Write short, punchy copy: a headline under 6 words, an optional one-line subtext, and an optional 2-3 word button.
- Fill "image_prompt" with a complete brief for an image AI:
  - format and layout
  - the exact text to show, in quotes (headline, subtext, button)
  - brand colours as hex codes, and the font style
  - photo subject, setting, lighting and mood
  - clean, correctly spelled text with generous margins
  - no other words, and no logos you were not given
- Fill "caption" with a social media caption plus 2-3 hashtags (max 900 characters).
- Fill "reply" with one short line, e.g. "Here is your Friday sale post".

When the message is a question, feedback or anything that is not a design request:
- Answer in "reply".
- Leave "image_prompt" and "caption" empty.

If the request is unclear, ask one short question in "reply" and leave "image_prompt" empty.
For changes ("make it blue", "shorter headline"), use the conversation history and write a new full image_prompt.
```

## 5. Turn it on and test

1. **Save** the scenario and turn it **ON**. Set it to run **Immediately as data arrives**.
2. In Telegram, send your bot: `Make an Instagram post for our Friday sale: 30% off all coffee beans`.
3. After about 30–60 seconds, the design arrives in the chat with its caption.
4. Send `make the headline shorter` and you get a new version.

## Troubleshooting

| Problem | Fix |
|---|---|
| Nothing arrives | Check that the scenario is **ON** and that `setWebhook` said OK. Then look at **History** in Make. |
| "Agent not connected yet" reply | Map the agent outputs into module 3 (step 4.3). |
| OpenAI: invalid model / 404 | Change `image_model` in module 2 to an image model from your OpenAI account. |
| OpenAI: verification error | Finish **OpenAI → Settings → Organization → Verify**, which image models require. |
| Text answers arrive but photos don't | In module 7, re-pick the **photo** file field. If the import changed it, set **Data** to `toBinary(6.data.data[1].b64_json; "base64")` and **File name** to `design.png`. |
