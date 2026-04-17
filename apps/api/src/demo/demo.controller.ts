import { Body, Controller, Get, Post } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import {
  ThrottleProfile,
  ThrottleAccountField,
  SkipMultiLayerThrottle,
} from "../throttle/multi-layer.guard.js";
import { THROTTLE_PROFILES } from "../throttle/throttle-profiles.constant.js";

@Controller("demo")
export class DemoController {
  @Get("public")
  @ThrottleProfile(THROTTLE_PROFILES.relaxed)
  getPublic(): { message: string; profile: string } {
    return { message: "Public endpoint — relaxed rate limit", profile: "relaxed" };
  }

  @Get("standard")
  getStandard(): { message: string; profile: string } {
    return { message: "Standard endpoint — default rate limit", profile: "standard" };
  }

  @Post("login")
  @ThrottleProfile(THROTTLE_PROFILES.strict)
  @ThrottleAccountField("email")
  login(
    @Body() body: { email: string; password: string },
  ): { message: string; profile: string; email: string } {
    return {
      message: "Login endpoint — strict + per-account rate limit",
      profile: "strict",
      email: body.email,
    };
  }

  @Get("protected")
  getProtected(): { message: string; profile: string } {
    return {
      message: "Protected endpoint — per-user rate limit when authenticated",
      profile: "standard",
    };
  }

  @Get("info")
  @SkipMultiLayerThrottle()
  @SkipThrottle()
  getInfo(): { message: string; layers: string[] } {
    return {
      message: "Rate limit info (not rate-limited)",
      layers: [
        "per-ip: 100/min (catches simple flooding)",
        "per-ja4: 200/min (catches IP rotation — same tool has same TLS fingerprint)",
        "per-session: profile-based (precision per-client via ip:ja4)",
        "per-account: 10/min (auth routes — catches credential stuffing)",
        "per-user: 60/min (authenticated — fairest limiting)",
      ],
    };
  }
}
