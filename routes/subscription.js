
const express = require("express");
const User = require("../models/User");
const SubscriptionRequest = require("../models/SubscriptionRequest");
const { userAuth } = require("../middleware/userAuth");
const { ownerAuth } = require("../middleware/ownerAuth");

const router = express.Router();

const PLANS = {
    monthly: { amount: 49, days: 30 },
    six_month: { amount: 200, days: 180 }
};

// Student: Check subscription status
router.get("/status", userAuth, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const user = await User.findById(userId).select(
            "subscriptionStatus subscriptionPlan subscriptionStartDate subscriptionEndDate"
        );

        if (!user) {
            return res.status(404).json({
                success: false,
                message: "User not found"
            });
        }

        if (
            user.subscriptionStatus === "active" &&
            user.subscriptionEndDate &&
            user.subscriptionEndDate <= new Date()
        ) {
            user.subscriptionStatus = "expired";
            await user.save();
        }

        res.json({
            success: true,
            subscription: {
                status: user.subscriptionStatus,
                plan: user.subscriptionPlan,
                startDate: user.subscriptionStartDate,
                endDate: user.subscriptionEndDate
            }
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Unable to fetch subscription"
        });
    }
});

// Student: Submit payment request
router.post("/request", userAuth, async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const { plan, utrNumber } = req.body;

        if (!PLANS[plan]) {
            return res.status(400).json({
                success: false,
                message: "Invalid subscription plan"
            });
        }

        if (
            typeof utrNumber !== "string" ||
            !/^[a-zA-Z0-9]{8,30}$/.test(utrNumber.trim())
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid UTR number is required"
            });
        }

        const user = await User.findById(userId);

        if (!user || !user.isActive) {
            return res.status(403).json({
                success: false,
                message: "User account is not active"
            });
        }

        const existingRequest = await SubscriptionRequest.findOne({
            user: userId,
            paymentStatus: "pending"
        });

        if (existingRequest) {
            return res.status(409).json({
                success: false,
                message: "You already have a pending payment request"
            });
        }

        const request = await SubscriptionRequest.create({
            user: userId,
            plan,
            amount: PLANS[plan].amount,
            utrNumber: utrNumber.trim(),
            paymentStatus: "pending"
        });

        res.status(201).json({
            success: true,
            message: "Payment request submitted. Activation requires owner verification.",
            requestId: request._id
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Unable to submit payment request"
        });
    }
});

// Owner: View pending payment requests
router.get("/owner/requests", ownerAuth, async (req, res) => {
    try {
        const requests = await SubscriptionRequest.find({
            paymentStatus: "pending"
        })
            .populate("user", "name email")
            .sort({ createdAt: 1 });

        res.json({ success: true, requests });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Unable to fetch payment requests"
        });
    }
});

// Owner: Approve only after checking actual payment credit
router.patch("/owner/requests/:id/approve", ownerAuth, async (req, res) => {
    try {
        const request = await SubscriptionRequest.findOne({
            _id: req.params.id,
            paymentStatus: "pending"
        });

        if (!request) {
            return res.status(404).json({
                success: false,
                message: "Pending request not found"
            });
        }

        const plan = PLANS[request.plan];

        if (!plan || request.amount !== plan.amount) {
            return res.status(400).json({
                success: false,
                message: "Payment request amount or plan is invalid"
            });
        }

        const user = await User.findById(request.user);

        if (!user || !user.isActive) {
            return res.status(404).json({
                success: false,
                message: "User not found or inactive"
            });
        }

        const now = new Date();
        const currentEnd =
            user.subscriptionStatus === "active" &&
            user.subscriptionEndDate > now
                ? user.subscriptionEndDate
                : now;

        const endDate = new Date(currentEnd);
        endDate.setDate(endDate.getDate() + plan.days);

        user.subscriptionStatus = "active";
        user.subscriptionPlan = request.plan;
        user.subscriptionStartDate =
            currentEnd > now ? user.subscriptionStartDate : now;
        user.subscriptionEndDate = endDate;

        request.paymentStatus = "approved";
        request.verifiedAt = now;
        request.ownerNote = "Payment verified and approved by owner";

        await user.save();
        await request.save();

        res.json({
            success: true,
            message: "Subscription activated successfully",
            subscriptionEndDate: endDate
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Unable to approve payment request"
        });
    }
});

// Owner: Reject payment request
router.patch("/owner/requests/:id/reject", ownerAuth, async (req, res) => {
    try {
        const request = await SubscriptionRequest.findOneAndUpdate(
            {
                _id: req.params.id,
                paymentStatus: "pending"
            },
            {
                $set: {
                    paymentStatus: "rejected",
                    ownerNote: "Payment request rejected by owner"
                }
            },
            { new: true }
        );

        if (!request) {
            return res.status(404).json({
                success: false,
                message: "Pending request not found"
            });
        }

        res.json({
            success: true,
            message: "Payment request rejected"
        });
    } catch (error) {
        res.status(500).json({
            success: false,
            message: "Unable to reject payment request"
        });
    }
});

module.exports = router;
