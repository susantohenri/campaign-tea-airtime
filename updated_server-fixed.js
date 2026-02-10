const express = require('express');
const puppeteer = require('puppeteer-core');
const cors = require('cors');
const { google } = require('googleapis');
const OpenAI = require('openai');
const fetch = require('node-fetch');
const fs = require('fs').promises;
const fsSync = require('fs');
const path = require('path');
const multer = require('multer');
const sharp = require('sharp');
require('dotenv').config();

const app = express();
const port = process.env.PORT || 3000;

// Create uploads directory if it doesn't exist
const uploadDir = path.join(__dirname, 'uploads');
if (!fsSync.existsSync(uploadDir)) {
    fsSync.mkdirSync(uploadDir, { recursive: true });
}

// Configure multer for file uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, 'upload-' + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({ 
    storage: storage,
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB limit
    fileFilter: (req, file, cb) => {
        const allowedTypes = /jpeg|jpg|png|gif|webp/;
        const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
        const mimetype = allowedTypes.test(file.mimetype);
        
        if (mimetype && extname) {
            return cb(null, true);
        } else {
            cb(new Error('Only image files are allowed!'));
        }
    }
});

app.use(cors({ origin: '*', methods: ['GET', 'POST'], credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(__dirname));

// Serve uploads directory for generated images
app.use('/uploads', express.static(uploadDir));

const AT_USERNAME = 'teaindustries';
const AT_API_KEY = 'atsk_472d1f7aaed489c5cf8e04d80fed2e50927bb3354f6e70f169ee449a3b855816e64a0948';
const AIR_TIME_ENDPOINT = 'https://api.africastalking.com/version1/airtime/send';
const SMS_ENDPOINT = 'https://api.africastalking.com/version1/messaging';

// OpenAI setup with validation
let openai;
try {
    if (!process.env.OPENAI_API_KEY) {
        console.error('⚠️  WARNING: OPENAI_API_KEY not found in environment variables');
    } else {
        openai = new OpenAI({
            apiKey: process.env.OPENAI_API_KEY
        });
        console.log('✓ OpenAI configured successfully');
    }
} catch (err) {
    console.error('⚠️  OpenAI initialization error:', err.message);
}

// Google Sheets setup with validation
let sheets;
let auth;
try {
    auth = new google.auth.GoogleAuth({
        keyFile: './service-account.json',
        scopes: ['https://www.googleapis.com/auth/spreadsheets'],
    });
    sheets = google.sheets({ version: 'v4', auth });
    console.log('✓ Google Sheets configured successfully');
} catch (err) {
    console.error('⚠️  Google Sheets initialization error:', err.message);
}

const SPREADSHEET_ID = '10XbO6JNdfDIc9RAiGVlsifT2R9YsfI1rTN2bYAGO4j8';
const SHEET_NAME = 'responses';

// Can image filenames
const CAN_IMAGES = ['lemon.png', 'peach.png', 'raspi.png'];

/**
 * Helper function to convert image file to base64
 */
async function imageToBase64(imagePath) {
    const imageBuffer = await fs.readFile(imagePath);
    return imageBuffer.toString('base64');
}

/**
 * Enhanced log function
 */
async function syncToSheet(data) {
    if (!sheets) {
        console.warn('Sheets not configured, skipping sync');
        return;
    }
    
    try {
        const response = await sheets.spreadsheets.values.get({
            spreadsheetId: SPREADSHEET_ID,
            range: `${SHEET_NAME}!A:F`,
        });

        const rows = response.data.values || [];
        const rowIndex = rows.findIndex(row => row[5] === data.shortcode);

        const values = [
            new Date().toISOString(),
            data.url || (rowIndex > -1 ? rows[rowIndex][1] : ''),
            data.phone || (rowIndex > -1 ? rows[rowIndex][2] : ''),
            data.status,
            data.message || '',
            data.shortcode || '',
        ];

        if (rowIndex > -1) {
            await sheets.spreadsheets.values.update({
                spreadsheetId: SPREADSHEET_ID,
                range: `${SHEET_NAME}!A${rowIndex + 1}:F${rowIndex + 1}`,
                valueInputOption: 'USER_ENTERED',
                resource: { values: [values] },
            });
            console.log('Updated existing row for:', data.shortcode);
        } else {
            await sheets.spreadsheets.values.append({
                spreadsheetId: SPREADSHEET_ID,
                range: `${SHEET_NAME}!A:F`,
                valueInputOption: 'USER_ENTERED',
                resource: { values: [values] },
            });
            console.log('Appended new row for:', data.shortcode);
        }
    } catch (err) {
        console.error('Sheet Sync Error:', err.message);
    }
}

function getShortcode(url) {
    const match = url.match(/instagram\.com\/(?:p|reel)\/([A-Za-z0-9_-]+)/);
    return match ? match[1] : null;
}

// SIMPLIFIED ENDPOINT: Just like ChatGPT - send images + prompt, get generated image
app.post('/api/generate-image', upload.single('selfie'), async (req, res) => {
    console.log('=== Generate Image Request Received ===');
    console.log('File received:', req.file ? 'Yes' : 'No');
    
    if (!openai) {
        console.error('OpenAI not configured');
        return res.status(500).json({ 
            success: false, 
            error: 'Image generation service not configured.' 
        });
    }
    
    if (!req.file) {
        return res.status(400).json({ 
            success: false, 
            error: 'Selfie image is required.' 
        });
    }

    const uploadedFilePath = req.file.path;
    const customPrompt = req.body.prompt || "Put me on the beach with this can";

    try {
        console.log('Starting ChatGPT-style image generation...');

        // Pick a random can
        const randomCan = CAN_IMAGES[Math.floor(Math.random() * CAN_IMAGES.length)];
        const canName = randomCan.replace('.png', '');
        const canPath = path.join(__dirname, randomCan);
        
        if (!fsSync.existsSync(canPath)) {
            throw new Error(`Can image not found: ${randomCan}`);
        }

        // Convert images to base64
        console.log('Converting images to base64...');
        const selfieBase64 = await imageToBase64(uploadedFilePath);
        const canBase64 = await imageToBase64(canPath);

        // THE KEY: Send to ChatGPT (GPT-4o) with simple prompt + images
        console.log('Sending to ChatGPT with prompt:', customPrompt);
        
        const chatResponse = await openai.chat.completions.create({
            model: "gpt-4o",
            messages: [
                {
                    role: "user",
                    content: [
                        {
                            type: "text",
                            text: `${customPrompt}

Create a DALL-E 3 prompt that will generate this exact scene. The prompt should:
1. Describe the person in the selfie in detail (appearance, clothing, pose)
2. Describe the drink can from the second image
3. Place them in the requested setting (beach, outdoor, etc.)
4. Make it look natural, professional, and Instagram-worthy
5. Specify lighting, composition, and mood

Write ONLY the DALL-E prompt, nothing else. Make it detailed and specific (max 400 words).`
                        },
                        {
                            type: "image_url",
                            image_url: {
                                url: `data:image/jpeg;base64,${selfieBase64}`
                            }
                        },
                        {
                            type: "image_url",
                            image_url: {
                                url: `data:image/png;base64,${canBase64}`
                            }
                        }
                    ]
                }
            ],
            max_tokens: 1000
        });

        const dallePrompt = chatResponse.choices[0].message.content;
        console.log('ChatGPT generated DALL-E prompt:', dallePrompt.substring(0, 200) + '...');

        // Now use DALL-E 3 to generate the image
        console.log('Generating image with DALL-E 3...');
        
        const dalleResponse = await openai.images.generate({
            model: "dall-e-3",
            prompt: dallePrompt,
            n: 1,
            size: "1024x1024",
            quality: "hd",
            style: "natural"
        });

        const generatedImageUrl = dalleResponse.data[0].url;
        console.log('Image generated successfully');

        // Download the generated image
        const imageResponse = await fetch(generatedImageUrl);
        if (!imageResponse.ok) {
            throw new Error(`Failed to download image: ${imageResponse.statusText}`);
        }
        
        const imageBuffer = Buffer.from(await imageResponse.arrayBuffer());

        // Save the image
        const filename = `generated_${Date.now()}.png`;
        const outputPath = path.join(uploadDir, filename);
        await fs.writeFile(outputPath, imageBuffer);
        
        console.log('Image saved:', outputPath);

        // Clean up uploaded file
        try {
            await fs.unlink(uploadedFilePath);
        } catch (unlinkErr) {
            console.warn('Could not delete temp file:', unlinkErr.message);
        }

        // Return the image URL
        res.json({ 
            success: true, 
            imageUrl: `/uploads/${filename}`,
            canUsed: canName,
            prompt: customPrompt
        });

    } catch (error) {
        console.error('=== Image Generation Error ===');
        console.error('Error:', error.message);
        
        // Clean up on error
        try {
            await fs.unlink(uploadedFilePath);
        } catch (err) {}
        
        let userMessage = 'Failed to generate image. Please try again.';
        
        if (error.message.includes('API key')) {
            userMessage = 'OpenAI API key configuration error.';
        } else if (error.message.includes('quota') || error.message.includes('rate limit')) {
            userMessage = 'Service temporarily unavailable. Please try again later.';
        } else if (error.message.includes('content_policy')) {
            userMessage = 'Image generation was blocked by content policy. Please try a different photo.';
        }
        
        res.status(500).json({ 
            success: false, 
            error: userMessage,
            details: process.env.NODE_ENV === 'development' ? error.message : undefined
        });
    }
});

app.post('/api/check-post', async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ success: false, error: 'URL is required' });
    
    const shortcode = getShortcode(url);
    if (!shortcode) return res.status(400).json({ success: false, error: 'Invalid URL' });

    if (sheets) {
        try {
            const response = await sheets.spreadsheets.values.get({
                spreadsheetId: SPREADSHEET_ID,
                range: `${SHEET_NAME}!A:F`,
            });

            const rows = response.data.values || [];
            const existingRow = rows.find(row => row[5] === shortcode);
            
            if (existingRow) {
                const status = existingRow[3];
                
                if (status && status !== 'Failed validation') {
                    console.log('Duplicate submission detected');
                    return res.status(400).json({ 
                        success: false, 
                        error: 'This post has already been submitted.' 
                    });
                }
            }
        } catch (err) {
            console.error('Error checking duplicates:', err.message);
        }
    }

    let browser;
    try {
        browser = await puppeteer.launch({
            executablePath: '/usr/bin/chromium',
            headless: true,
            args: ['--no-sandbox', '--disable-setuid-sandbox']
        });

        const page = await browser.newPage();
        await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36');
        await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });

        const postData = await page.evaluate(() => {
            const caption = document.querySelector('h1')?.innerText || 
                           document.querySelector('meta[property="og:description"]')?.content || '';
            return { caption };
        });

        await browser.close();

        const caption = postData.caption;
        const hashtags = ['#RidiculouslyGood', '#WalMart'];
        const tags = ['@Tea.Industries', '@howridiculous'];

        const foundHashtags = hashtags.filter(h => caption.toLowerCase().includes(h.toLowerCase()));
        const foundTags = tags.filter(t => caption.toLowerCase().includes(t.toLowerCase()));

        if (foundHashtags.length < hashtags.length || foundTags.length < tags.length) {
            await syncToSheet({ shortcode, url, status: 'Failed validation', message: 'Missing hashtags/tags' });
            const missing = [
                ...hashtags.filter(h => !foundHashtags.includes(h)),
                ...tags.filter(t => !foundTags.includes(t))
            ];
            return res.json({ success: false, error: `Missing: ${missing.join(', ')}` });
        }

        await syncToSheet({ shortcode, url, status: 'Validated', message: 'Ready for payment' });
        res.json({ success: true, caption, shortcode });

    } catch (error) {
        console.error('Puppeteer error:', error.message);
        if (browser) await browser.close();
        await syncToSheet({ shortcode, url, status: 'Error', message: error.message });
        res.status(500).json({ success: false, error: 'Failed to validate post.' });
    }
});

app.post('/api/send-airtime', async (req, res) => {
    const { phone, countryCode, shortcode } = req.body;
    
    if (!phone || !countryCode || !shortcode) {
        return res.status(400).json({ success: false, message: 'Missing required fields' });
    }

    let normalizedPhone = phone.trim().replace(/\s+/g, '');
    if (normalizedPhone.startsWith('0')) {
        normalizedPhone = normalizedPhone.substring(1);
    }
    const fullPhone = countryCode + normalizedPhone;

    try {
        const response = await fetch(AIR_TIME_ENDPOINT, {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json', 
                'apiKey': AT_API_KEY,
                'Accept': 'application/json'
            },
            body: JSON.stringify({
                username: AT_USERNAME,
                recipients: [{ phoneNumber: fullPhone, amount: 'ZAR 10.00' }]
            })
        });

        const data = await response.json();
        console.log('Airtime API response:', data);

        if (data.numSent === 1) {
            console.log('✓ Airtime sent to:', fullPhone);
            await syncToSheet({ 
                shortcode, 
                phone: fullPhone, 
                status: 'Paid', 
                message: 'Payment successful' 
            });

            if (sheets) {
                try {
                    const referralResponse = await sheets.spreadsheets.values.get({
                        spreadsheetId: SPREADSHEET_ID,
                        range: `Referrals!A:F`,
                    });

                    const referralRows = referralResponse.data.values || [];
                    const referralIndex = referralRows.findIndex(row => 
                        row[2] === fullPhone && row[3] === 'Pending'
                    );

                    if (referralIndex > -1) {
                        const referrerPhone = referralRows[referralIndex][1];
                        
                        const referrerResponse = await fetch(AIR_TIME_ENDPOINT, {
                            method: 'POST',
                            headers: { 
                                'Content-Type': 'application/json', 
                                'apiKey': AT_API_KEY,
                                'Accept': 'application/json'
                            },
                            body: JSON.stringify({
                                username: AT_USERNAME,
                                recipients: [{ phoneNumber: referrerPhone, amount: 'ZAR 10.00' }]
                            })
                        });

                        const referrerData = await referrerResponse.json();
                        
                        if (referrerData.numSent === 1) {
                            await sheets.spreadsheets.values.update({
                                spreadsheetId: SPREADSHEET_ID,
                                range: `Referrals!D${referralIndex + 1}:E${referralIndex + 1}`,
                                valueInputOption: 'USER_ENTERED',
                                resource: { values: [['Paid', new Date().toISOString()]] },
                            });
                            console.log('✓ Referral bonus sent');
                        }
                    }
                } catch (err) {
                    console.error('Referral payment error:', err.message);
                }
            }

            res.json({ success: true });
        } else {
            const errMsg = data.errorMessage || 
                          (data.SMSMessageData?.Recipients?.[0]?.status) || 
                          'Failed to send airtime';
            await syncToSheet({ 
                shortcode, 
                phone: fullPhone, 
                status: 'Airtime Failed', 
                message: errMsg 
            });
            res.json({ success: false, message: errMsg });
        }
    } catch (err) {
        console.error('Airtime error:', err.message);
        await syncToSheet({ 
            shortcode, 
            phone: fullPhone, 
            status: 'Error', 
            message: err.message 
        });
        res.status(500).json({ success: false, message: 'Payment processing failed' });
    }
});

app.post('/api/submit-referral', async (req, res) => {
    const { referrerPhone, referrerCountryCode, friendPhone, friendCountryCode } = req.body;
    
    if (!referrerPhone || !referrerCountryCode || !friendPhone || !friendCountryCode) {
        return res.status(400).json({ 
            success: false, 
            message: 'All fields are required' 
        });
    }

    const normalizePhone = (phone, code) => {
        let normalized = phone.trim().replace(/\s+/g, '');
        if (normalized.startsWith('0')) {
            normalized = normalized.substring(1);
        }
        return code + normalized;
    };

    const fullReferrerPhone = normalizePhone(referrerPhone, referrerCountryCode);
    const fullFriendPhone = normalizePhone(friendPhone, friendCountryCode);

    if (fullReferrerPhone === fullFriendPhone) {
        return res.status(400).json({ 
            success: false, 
            message: 'You cannot refer yourself!' 
        });
    }

    if (!sheets) {
        return res.status(500).json({ 
            success: false, 
            message: 'Referral system not configured' 
        });
    }

    try {
        const response = await sheets.spreadsheets.values.get({
            spreadsheetId: SPREADSHEET_ID,
            range: `Referrals!A:F`,
        });

        const rows = response.data.values || [];
        const existingReferral = rows.find(row => row[2] === fullFriendPhone);
        
        if (existingReferral) {
            return res.status(400).json({ 
                success: false, 
                message: 'This friend has already been referred!' 
            });
        }

        const values = [
            new Date().toISOString(),
            fullReferrerPhone,
            fullFriendPhone,
            'Pending',
            '',
            ''
        ];

        await sheets.spreadsheets.values.append({
            spreadsheetId: SPREADSHEET_ID,
            range: `Referrals!A:F`,
            valueInputOption: 'USER_ENTERED',
            resource: { values: [values] },
        });

        console.log('Referral saved');
        
        try {
            const smsMessage = `Hey! Your friend invited you to get R10 FREE airtime! http://airtime.today`;
            
            const smsResponse = await fetch(SMS_ENDPOINT, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'apiKey': AT_API_KEY,
                    'Accept': 'application/json'
                },
                body: new URLSearchParams({
                    username: AT_USERNAME,
                    to: fullFriendPhone,
                    message: smsMessage
                })
            });

            const smsData = await smsResponse.json();

            if (smsData.SMSMessageData?.Recipients?.[0]?.status === 'Success') {
                res.json({ 
                    success: true, 
                    message: 'Referral submitted and invite sent!' 
                });
            } else {
                res.json({ 
                    success: true, 
                    message: 'Referral submitted, SMS failed.' 
                });
            }
        } catch (smsErr) {
            res.json({ 
                success: true, 
                message: 'Referral submitted, SMS failed.' 
            });
        }
    } catch (err) {
        console.error('Referral error:', err.message);
        res.status(500).json({ 
            success: false, 
            message: 'Failed to submit referral' 
        });
    }
});

app.use((req, res) => {
    res.status(404).json({
        success: false,
        error: 'Route not found'
    });
});

app.listen(port, () => {
    console.log('\n========================================');
    console.log('✓ Server started!');
    console.log('========================================');
    console.log(`URL: http://localhost:${port}`);
    console.log('OpenAI configured:', !!openai);
    console.log('Google Sheets configured:', !!sheets);
    console.log('Available cans:', CAN_IMAGES.join(', '));
    console.log('\nRoutes:');
    console.log('  POST /api/generate-image');
    console.log('  POST /api/check-post');
    console.log('  POST /api/send-airtime');
    console.log('  POST /api/submit-referral');
    console.log('========================================\n');
});
