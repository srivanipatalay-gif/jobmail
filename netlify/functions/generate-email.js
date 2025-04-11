// File: /AI Email Extension Dev - Migration/Server/JobMail_AI/netlify/functions/generate-email.js

const { connectToDatabase } = require('./utils/database');
const fetch = require('node-fetch'); // Ensure node-fetch@2 is installed

// Preferred roles list (can be defined here or loaded if needed)
const preferredRoles = [
    "NodeJs Developer", "Full Stack Web", "Backend Developer", "Frontend Developer",
    "Software Engineer", "Web Developer", "Backend Engineer", "Frontend Engineer",
    "Full Stack Engineer", "Gen AI Engineer", "AI Engineer"
];

/**
 * Helper function to build the Gemini API request configuration.
 * @param {string} prompt The prompt text.
 * @param {string} apiKey The Gemini API key.
 * @param {string} model The model name (e.g., "gemini-1.5-flash-latest").
 * @param {number} temperature The generation temperature.
 * @returns {object} { apiEndpoint, headers, body }
 */
function buildApiRequestConfig(prompt, apiKey, model, temperature) {
    const apiEndpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
    const headers = { 'Content-Type': 'application/json' };
    const body = {
        contents: [{
            role: "user",
            parts: [{ text: prompt }]
        }],
        generationConfig: {
            temperature: temperature,
            // maxOutputTokens: 8192, // Optional
        },
         safetySettings: [ // Explicitly set safety settings to BLOCK_NONE as requested
             { category: "HARM_CATEGORY_HARASSMENT", threshold: "BLOCK_NONE" },
             { category: "HARM_CATEGORY_HATE_SPEECH", threshold: "BLOCK_NONE" },
             { category: "HARM_CATEGORY_SEXUALLY_EXPLICIT", threshold: "BLOCK_NONE" },
             { category: "HARM_CATEGORY_DANGEROUS_CONTENT", threshold: "BLOCK_NONE" },
        ],
    };
    return { apiEndpoint, headers, body };
}


/**
 * Calls the Gemini API with retry logic.
 * @param {string} prompt The prompt for the API call.
 * @param {string} apiKey The Gemini API Key.
 * @param {string} model The model name to use.
 * @param {number} temperature The generation temperature.
 * @param {number} [retries=1] Number of remaining retries.
 * @returns {Promise<object>} The JSON response data from the API.
 * @throws {Error} Throws error on failure after retries.
 */
async function callGeminiWithRetry(prompt, apiKey, model, temperature, retries = 1) {
    const { apiEndpoint, headers, body } = buildApiRequestConfig(prompt, apiKey, model, temperature);
    const attemptNumber = 2 - retries; // Calculate attempt number for logging

    console.log(`Calling Gemini API (Attempt ${attemptNumber}). Endpoint: ${apiEndpoint.split('?')[0]}, Model: ${model}, Temp: ${temperature}`);

    try {
        const response = await fetch(apiEndpoint, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(body)
        });

        // --- Error Handling ---
        if (!response.ok) {
            let errorBody;
            try {
                errorBody = await response.json();
            } catch (e) {
                errorBody = { error: { message: `API Error (${response.status}): ${response.statusText}` } };
            }
            const errorMessage = errorBody.error?.message || `API Error (${response.status}): ${response.statusText}`;
            console.error(`Gemini API Error (Attempt ${attemptNumber}, Status ${response.status}):`, errorMessage, errorBody);

            // Retry logic for specific server/rate limit errors
            if ((response.status === 500 || response.status === 503 || response.status === 429) && retries > 0) {
                console.warn(`Retrying Gemini API call after ${response.status} error. Retries left: ${retries - 1}`);
                await new Promise(resolve => setTimeout(resolve, 1000)); // Wait 1 second
                return callGeminiWithRetry(prompt, apiKey, model, temperature, retries - 1);
            }
            throw new Error(errorMessage); // Throw for non-retried errors
        }

        // --- Success Handling ---
        const data = await response.json();

        // Check for safety blocks or empty response structure
         if (!data.candidates || data.candidates.length === 0 || !data.candidates[0].content?.parts?.[0]?.text) {
             let blockReason = "Unknown reason or empty response";
             if (data.promptFeedback?.blockReason) {
                  blockReason = `Safety Filter: ${data.promptFeedback.blockReason}`;
             } else if (data.candidates?.[0]?.finishReason === 'SAFETY') {
                 blockReason = 'Safety Filter: SAFETY';
             } else if (!data.candidates?.[0]?.content?.parts?.[0]?.text) {
                 blockReason = "Empty content part in response";
             }
              console.warn(`Gemini content possibly blocked or empty. Reason: ${blockReason}`, data);
              // Throw a specific error for blocked/empty content to be caught by the main handler
              throw new Error(`Content generation blocked or empty: ${blockReason}`);
         }

        console.log(`Gemini API call (Attempt ${attemptNumber}) successful.`);
        return data; // Return the full response data on success

    } catch (error) {
        console.error(`Error during fetch/processing Gemini response (Attempt ${attemptNumber}):`, error.message);
        // Retry on network errors
         if (error instanceof Error && (error.message.includes('fetch') || error.message.includes('network') || error.name === 'FetchError') && retries > 0) {
             console.warn(`Retrying Gemini API call after fetch error. Retries left: ${retries - 1}`);
             await new Promise(resolve => setTimeout(resolve, 1000));
             return callGeminiWithRetry(prompt, apiKey, model, temperature, retries - 1);
         }
        // Re-throw the error if retries exhausted or not a network error
        throw error;
    }
}


// --- Main Handler ---
exports.handler = async (event, context) => {
     const geminiApiKey = process.env.GEMINI_API_KEY;
     if (!geminiApiKey || geminiApiKey === 'LOCAL_TEST_KEY_PLACEHOLDER') {
         console.error("FATAL ERROR: GEMINI_API_KEY environment variable is not set or is a placeholder.");
         return { statusCode: 500, body: JSON.stringify({ error: 'Server configuration error: Missing or invalid API key' }) };
     }

    if (event.httpMethod !== 'POST') {
        return { statusCode: 405, body: JSON.stringify({ error: 'Method Not Allowed' }) };
    }

    let payload;
    try {
        payload = JSON.parse(event.body);
    } catch (error) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Invalid JSON body' }) };
    }

    const { userId, jobText, resumeText } = payload;

    if (!userId || !jobText || !resumeText) {
        return { statusCode: 400, body: JSON.stringify({ error: 'Missing required fields: userId, jobText, resumeText' }) };
    }

    let needsUpdate = false;
    let lastReset = null;
    let extractedJobData = null; // To store data from the first call

    try {
        const db = await connectToDatabase();
        const usersCollection = db.collection('users');

        // --- 1. Fetch User and Check Usage ---
        const user = await usersCollection.findOne({ userId: userId });
        if (!user) { return { statusCode: 404, body: JSON.stringify({ error: 'User not found' }) }; }

        const currentDate = new Date();
        const currentDateStr = currentDate.toISOString().split('T')[0];
        let usageCount = user.emailCount || 0;
        lastReset = user.lastReset || '1970-01-01';

        if (lastReset !== currentDateStr) {
            console.log(`Usage reset for user ${userId}. Old date: ${lastReset}, New date: ${currentDateStr}`);
            usageCount = 0; lastReset = currentDateStr; needsUpdate = true;
        }

        const isPremium = user.isPremium && user.premiumExpiration && new Date(user.premiumExpiration) > currentDate;
        const limit = isPremium ? 40 : 10;

        if (usageCount >= limit) {
            console.log(`Usage limit reached for user ${userId}. Count: ${usageCount}, Limit: ${limit}, Premium: ${isPremium}`);
            return {
                statusCode: 429,
                body: JSON.stringify({
                    error: 'Daily email limit reached.',
                    usage: { count: usageCount, limit: limit, isPremium: isPremium, canSend: false }
                }),
                headers: { 'Content-Type': 'application/json' }
            };
        }

        // --- 2. First API Call: Extract Job Data ---
        console.log(`Attempting job data extraction for user ${userId}. Current count: ${usageCount}`);
        const emailRegex = /([a-zA-Z0-9._-]+@[a-zA-Z0-9._-]+\.[a-zA-Z0-9_-]+)/gi;
        const preExtractedEmail = jobText.match(emailRegex)?.[0] || 'NA'; // Pre-extract email for the prompt

        const extractionPrompt = `
You are an experienced HR Analyst skilled in extracting key details from job postings or LinkedIn messages.

Given the following text:
---
${jobText}
---
We potentially identified an email address: ${preExtractedEmail}.

**Preferred Roles**:
${preferredRoles.join(", ")}

**Task:**
1. Extract the company name from the job description. Usually in email the text after @ sign is company's name you can format (remove .com or any if there is, Make usual formatting like making First letter capital, adding space because in email its always Continuous) that to name and use it if name is clearly not mentioned but If not found, return "NA".
2. Extract all possible job roles/titles mentioned (output as an array in "rolesFound"). If no role is explicitly mentioned (common in messages), try to infer it from the context or if not possible, default to "Relevant Role".
3. From the roles found/inferred, choose the single best matching role from the Preferred Roles list above. If none match or only "Relevant Role" was found, return the most appropriate role found, or "Relevant Role" if nothing specific is identified. This chosen role should be placed in the "chosenRole" field.
4. Provide a concise "jobSummary" focusing on key responsibilities, required skills, or the core topic of the message. Keep it brief and relevant for email tailoring. Exclude pleasantries or irrelevant details.
5. Include the most likely contact "email" in the final JSON. Prioritize explicitly mentioned emails. If the preExtractedEmail (${preExtractedEmail}) looks valid and no other email is explicitly found in the text, use it. If uncertain or none found, return "NA".

**Return Format (Strict JSON):**
{
"company": "[company_value or NA]",
"rolesFound": ["role1", "role2", ... or "Relevant Role"],
"chosenRole": "[best matching role or found role or Relevant Role]",
"jobSummary": "[short summary]",
"email": "[email_value or NA]"
}
`;
        // Use lower temperature for extraction
        const extractionResultData = await callGeminiWithRetry(extractionPrompt, geminiApiKey, "gemini-2.0-flash", 0.3); // Changed model name to recommended

        // Parse the extracted JSON content
        let geminiContentText = extractionResultData.candidates[0].content.parts[0].text.trim();
        geminiContentText = geminiContentText.replace(/^```json\s*/, '').replace(/\s*```$/, ''); // Clean markdown
        try {
            extractedJobData = JSON.parse(geminiContentText);
            console.log(`Extraction successful for user ${userId}. Data:`, extractedJobData);
        } catch (jsonError) {
            console.error(`Failed to parse JSON from extraction response for user ${userId}:`, jsonError.message, "Raw content:", geminiContentText);
            throw new Error(`Failed to parse job data from AI response: ${jsonError.message}`);
        }

        // Refine extracted data (handle potential inconsistencies)
        const finalEmail = (extractedJobData.email === 'NA' && preExtractedEmail !== 'NA') ? preExtractedEmail : (extractedJobData.email || "NA");
        const finalChosenRole = extractedJobData.chosenRole || (extractedJobData.rolesFound && extractedJobData.rolesFound.length > 0 ? extractedJobData.rolesFound[0] : "Relevant Role");
        const finalJobSummary = extractedJobData.jobSummary || "No summary extracted.";
        const finalCompany = extractedJobData.company || "NA";

        // Prepare jobData object for the next step
        const jobDataForGeneration = {
            company: finalCompany,
            role: finalChosenRole, // Use chosenRole field name consistently
            email: finalEmail,
            summary: finalJobSummary
        };


        // --- 3. Second API Call: Generate Email Body ---
        console.log(`Attempting email body generation for user ${userId}.`);
        const generationPrompt = `
You are a professional career coach specializing in crafting compelling job application emails or professional replies based on context. Return ONLY the email body, with no additional text, preamble, or explanations.

**Context:**
- **Company:** ${jobDataForGeneration.company === 'NA' ? 'The organization' : jobDataForGeneration.company}
- **Position/Topic:** ${jobDataForGeneration.role === 'Relevant Role' ? 'the opportunity mentioned' : jobDataForGeneration.role}
- **Recipient Email (if known):** ${jobDataForGeneration.email}
- **Summary of Job Posting/Message:** ${jobDataForGeneration.summary}

**Candidate's Resume Snippets (Use for relevant skills/experience):**
${resumeText}

**Candidate Resume Details**
${resumeText}

**Email Requirements:**
1. **Introduction:** Briefly introduce yourself, mentioning most recent work in AI and full-stack.
2. **Skills & Experiences:** Highlight 2-3 specific skills or experiences from your resume that directly relate to the job role at ${jobDataForGeneration.company === 'NA' ? 'The organization' : jobDataForGeneration.company}. Do not include numerical values; focus on the impact you made.
3. **Interest:** Express genuine enthusiasm for the company and the specific position.
4. **Closing:** Include a final sign-off note and candidate name from resume along with Phone Number if available.
5. **Length:** Aim for 150-250 words to ensure the email is concise yet comprehensive.
6. **Attachments:** Mention that you have attached your resume for their review.
7. **Tone:** Maintain a professional and enthusiastic tone throughout. Never say "Dear" in beginning, you can say "Greetings" or any words like that.

**Additional Instructions:**
- Ensure the email is unique and avoids repetitive phrases.
- Do not include any placeholders or generic statements like "I hope this finds you well."
- Do not add any introductory text, explanations, or notes (e.g., "Here's a draft email...").
- The email should be tailored specifically to the job and company details provided.
- Personalization and uniqueness are critical to avoid spam filters.
- **Do not include the subject line or jargon in the email body.**

**Task:** Generate a email body based on the context.
`;
        // Use higher temperature for generation
        const generationResultData = await callGeminiWithRetry(generationPrompt, geminiApiKey, "gemini-2.0-flash", 0.6); // Changed model name to recommended

        let finalEmailContent = generationResultData.candidates[0].content.parts[0].text.trim();
        // Basic cleaning (remove potential markdown/preamble) - Reuse original logic
        finalEmailContent = finalEmailContent.replace(/^```(text|email)?\s*/i, '').replace(/\s*```$/, '');
        if (/^(here'?s|subject:|dear hiring manager)/i.test(finalEmailContent.substring(0, 50))) {
            console.warn(`Generated email for user ${userId} might contain unwanted preamble.`);
            finalEmailContent = finalEmailContent.replace(/^here'?s the email body:/i, '').trim();
            finalEmailContent = finalEmailContent.replace(/^dear hiring manager,?\s*/i, '').trim();
            finalEmailContent = finalEmailContent.replace(/^subject:.*?\n/i, '').trim(); // Added subject removal
        }

        console.log(`Email body generation successful for user ${userId}.`);


        // --- 4. Update Usage Count in DB (Only after BOTH calls succeed) ---
        const newUsageCount = usageCount + 1;
        const updateData = { $set: { emailCount: newUsageCount, lastReset: lastReset } };
        await usersCollection.updateOne({ userId: userId }, updateData);
        needsUpdate = false; // Reset flag
        console.log(`Usage count updated for user ${userId} to ${newUsageCount}`);

        // --- 5. Return Success Response ---
         const finalUsage = {
            count: newUsageCount, limit: limit, isPremium: isPremium, canSend: newUsageCount < limit
        };

        // ***** CHANGE: Return extractedData *****
        return {
            statusCode: 200,
            body: JSON.stringify({
                emailContent: finalEmailContent,
                // Include the extracted and refined data for the client
                extractedData: jobDataForGeneration,
                usage: finalUsage
            }),
             headers: { 'Content-Type': 'application/json' }
        };
        // ***** END CHANGE *****

    } catch (error) { // Catch errors from DB calls or API calls
        console.error(`Error in handler for user ${userId}:`, error);
         // Attempt to update reset date if needed, even on error
         if (needsUpdate && userId && lastReset) {
            try {
                const db = await connectToDatabase();
                await db.collection('users').updateOne({ userId: userId }, { $set: { emailCount: 0, lastReset: lastReset } });
                console.log(`Reset usage count/date for user ${userId} after error.`);
            } catch (updateError) {
                console.error(`Failed to update usage count/date for user ${userId} after error:`, updateError);
            }
         }
        // Determine appropriate status code based on error type if possible
        let statusCode = 500;
        if (error.message.includes("limit reached")) statusCode = 429;
        if (error.message.includes("blocked")) statusCode = 400; // Content blocked
        if (error.message.includes("parse job data")) statusCode = 500; // Or maybe 400 if AI gives bad JSON

        return {
            statusCode: statusCode,
            body: JSON.stringify({ error: error.message || 'Internal Server Error' }),
            headers: { 'Content-Type': 'application/json' }
        };
    }
};